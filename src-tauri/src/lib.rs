use rand::Rng;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::State;

struct AppState {
    db: Mutex<Connection>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Candidate {
    pub id: i64,
    pub name: String,
    pub weight: i32,
    pub is_active: bool,
}

#[derive(Serialize, Deserialize)]
pub struct SpinResult {
    pub winner_name: String,
    pub winner_index: usize,
}

#[derive(Serialize, Deserialize)]
pub struct AuditLog {
    pub id: i64,
    pub winner_name: String,
    pub total_candidates: i32,
    pub assigned_weight: i32,
    pub chance_percentage: f64,
    pub spun_at: String,
}

fn init_db(conn: &Connection) {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS candidates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            weight INTEGER DEFAULT 10,
            is_active INTEGER DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS spin_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            winner_name TEXT NOT NULL,
            total_candidates INTEGER NOT NULL,
            assigned_weight INTEGER NOT NULL,
            chance_percentage REAL NOT NULL,
            spun_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );",
    )
    .expect("Failed to initialize database");
}

#[tauri::command]
fn get_candidates(state: State<AppState>) -> Vec<Candidate> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare("SELECT id, name, weight, is_active FROM candidates ORDER BY id ASC")
        .unwrap();

    stmt.query_map([], |row| {
        Ok(Candidate {
            id: row.get(0)?,
            name: row.get(1)?,
            weight: row.get(2)?,
            is_active: row.get::<_, i32>(3)? == 1,
        })
    })
    .unwrap()
    .filter_map(Result::ok)
    .collect()
}

#[tauri::command]
fn sync_candidates(state: State<AppState>, names: Vec<String>) -> Result<(), String> {
    let mut conn = state.db.lock().unwrap();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let mut existing_stmt = tx
        .prepare("SELECT name, weight FROM candidates")
        .map_err(|e| e.to_string())?;
    let existing_map: HashMap<String, i32> = existing_stmt
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();
    drop(existing_stmt);

    tx.execute("DELETE FROM candidates", [])
        .map_err(|e| e.to_string())?;

    let mut stmt = tx
        .prepare("INSERT INTO candidates (name, weight, is_active) VALUES (?1, ?2, 1)")
        .map_err(|e| e.to_string())?;

    for name in names {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            let preserved_weight = existing_map.get(trimmed).copied().unwrap_or(10);
            let _ = stmt.execute(params![trimmed, preserved_weight]);
        }
    }
    drop(stmt);
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn set_all_weights(state: State<AppState>, weights: Vec<(i64, i32)>) -> Result<(), String> {
    let mut conn = state.db.lock().unwrap();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    {
        let mut stmt = tx
            .prepare("UPDATE candidates SET weight = ?1 WHERE id = ?2")
            .map_err(|e| e.to_string())?;
        for (id, weight) in weights {
            stmt.execute(params![weight, id])
                .map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn set_weights_by_name(state: State<AppState>, weights: Vec<(String, i32)>) -> Result<(), String> {
    let mut conn = state.db.lock().unwrap();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    {
        let mut stmt = tx
            .prepare("UPDATE candidates SET weight = ?1 WHERE name = ?2")
            .map_err(|e| e.to_string())?;
        for (name, weight) in weights {
            stmt.execute(params![weight, name])
                .map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn spin_wheel(state: State<AppState>) -> Result<SpinResult, String> {
    let candidates = get_candidates(state.clone());
    let active: Vec<Candidate> = candidates.into_iter().filter(|c| c.is_active).collect();

    if active.is_empty() {
        return Err("No active candidates!".into());
    }

    let total_weight: i32 = active.iter().map(|c| c.weight.max(0)).sum();
    if total_weight == 0 {
        return Err("Total weight must be greater than 0!".into());
    }

    let mut rng = rand::thread_rng();
    let mut roll = rng.gen_range(0..total_weight);
    let mut selected_idx = 0;

    for (i, candidate) in active.iter().enumerate() {
        let w = candidate.weight.max(0);
        if roll < w {
            selected_idx = i;
            break;
        }
        roll -= w;
    }

    let winner = &active[selected_idx];
    let chance_pct = (winner.weight as f64 / total_weight as f64) * 100.0;

    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO spin_history (winner_name, total_candidates, assigned_weight, chance_percentage) 
             VALUES (?1, ?2, ?3, ?4)",
            params![winner.name, active.len() as i32, winner.weight, chance_pct],
        ).unwrap();
    }

    Ok(SpinResult {
        winner_name: winner.name.clone(),
        winner_index: selected_idx,
    })
}

#[tauri::command]
fn get_history(state: State<AppState>) -> Vec<AuditLog> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare("SELECT id, winner_name, total_candidates, assigned_weight, chance_percentage, spun_at FROM spin_history ORDER BY id DESC LIMIT 200")
        .unwrap();

    stmt.query_map([], |row| {
        Ok(AuditLog {
            id: row.get(0)?,
            winner_name: row.get(1)?,
            total_candidates: row.get(2)?,
            assigned_weight: row.get(3)?,
            chance_percentage: row.get(4)?,
            spun_at: row.get(5)?,
        })
    })
    .unwrap()
    .filter_map(Result::ok)
    .collect()
}

#[tauri::command]
fn clear_history(state: State<AppState>) -> Result<(), String> {
    let conn = state.db.lock().unwrap();
    conn.execute("DELETE FROM spin_history", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_history_item(
    state: State<AppState>,
    winner_name: String,
    spun_at: String,
) -> Result<(), String> {
    let conn = state.db.lock().unwrap();
    conn.execute(
        "DELETE FROM spin_history WHERE id IN (SELECT id FROM spin_history WHERE winner_name = ?1 AND spun_at = ?2 LIMIT 1)",
        params![winner_name, spun_at],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db_path = if std::path::Path::new("src-tauri").exists() {
        "wheel_vault.db"
    } else {
        "../wheel_vault.db"
    };

    let conn = Connection::open(db_path).expect("Cannot open DB");
    init_db(&conn);

    tauri::Builder::default()
        .manage(AppState {
            db: Mutex::new(conn),
        })
        .invoke_handler(tauri::generate_handler![
            get_candidates,
            sync_candidates,
            set_all_weights,
            set_weights_by_name,
            spin_wheel,
            get_history,
            clear_history,
            delete_history_item
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
