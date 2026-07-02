const mysql = require('mysql2/promise');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const dbType = process.env.DB_TYPE || 'sqlite';
let pool = null; // for mysql
let sqliteDb = null; // for sqlite

// Helper to check if MySQL is configured and reachable
async function initDb() {
  if (dbType === 'mysql') {
    try {
      console.log('Connecting to MySQL Database...');
      pool = mysql.createPool({
        host: process.env.DB_HOST || '127.0.0.1',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'emailflow',
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
      });
      // Test connection
      const connection = await pool.getConnection();
      console.log('Connected to MySQL database successfully.');
      connection.release();
      await runMigrations('mysql');
    } catch (err) {
      console.error('MySQL connection failed. Falling back to SQLite database...', err.message);
      await initSqlite();
    }
  } else {
    await initSqlite();
  }
}

async function initSqlite() {
  console.log('Initializing SQLite Database...');
  const dbPath = path.resolve(__dirname, '../../emailflow.db');
  
  return new Promise((resolve, reject) => {
    sqliteDb = new sqlite3.Database(dbPath, (err) => {
      if (err) {
        console.error('Could not connect to SQLite database:', err);
        return reject(err);
      }
      console.log(`Connected to SQLite database at: ${dbPath}`);
      runMigrations('sqlite').then(resolve).catch(reject);
    });
  });
}

// Unified query abstraction
async function query(sql, params = []) {
  // If database is not initialized yet
  if (!pool && !sqliteDb) {
    await initDb();
  }

  // Replace standard MySQL variables if needed, though positional ? works for both
  if (pool) {
    const [rows] = await pool.query(sql, params);
    return [rows];
  } else if (sqliteDb) {
    return new Promise((resolve, reject) => {
      // For SELECT queries
      const isSelect = sql.trim().toLowerCase().startsWith('select') || sql.trim().toLowerCase().startsWith('show') || sql.trim().toLowerCase().startsWith('explain');
      
      if (isSelect) {
        sqliteDb.all(sql, params, (err, rows) => {
          if (err) return reject(err);
          resolve([rows]);
        });
      } else {
        sqliteDb.run(sql, params, function (err) {
          if (err) return reject(err);
          resolve([{ insertId: this.lastID, affectedRows: this.changes }]);
        });
      }
    });
  } else {
    throw new Error('Database not initialized');
  }
}

// Database migrations helper
async function runMigrations(type) {
  const isSqlite = type === 'sqlite';
  const autoInc = isSqlite ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'INT AUTO_INCREMENT PRIMARY KEY';
  const textType = 'TEXT';
  const timestampType = isSqlite ? 'DATETIME DEFAULT CURRENT_TIMESTAMP' : 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP';
  const timestampUpdateType = isSqlite ? 'DATETIME DEFAULT CURRENT_TIMESTAMP' : 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP';

  // Array of table definitions
  const tables = [
    `CREATE TABLE IF NOT EXISTS users (
      id ${autoInc},
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      password VARCHAR(255) NOT NULL,
      created_at ${timestampType}
    )`,
    `CREATE TABLE IF NOT EXISTS contacts (
      id ${autoInc},
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      company VARCHAR(255),
      phone VARCHAR(50),
      tags ${textType},
      country VARCHAR(100),
      created_at ${timestampType}
    )`,
    `CREATE TABLE IF NOT EXISTS templates (
      id ${autoInc},
      name VARCHAR(255) NOT NULL,
      subject VARCHAR(255) NOT NULL,
      html_content ${textType} NOT NULL,
      created_at ${timestampType}
    )`,
    `CREATE TABLE IF NOT EXISTS campaigns (
      id ${autoInc},
      name VARCHAR(255) NOT NULL,
      subject VARCHAR(255) NOT NULL,
      template_id INT,
      status VARCHAR(50) DEFAULT 'draft',
      scheduled_at DATETIME,
      sent_count INT DEFAULT 0,
      open_count INT DEFAULT 0,
      click_count INT DEFAULT 0,
      bounce_count INT DEFAULT 0,
      created_at ${timestampType}
    )`,
    `CREATE TABLE IF NOT EXISTS campaign_recipients (
      id ${autoInc},
      campaign_id INT,
      contact_id INT,
      status VARCHAR(50) DEFAULT 'pending',
      sent_at DATETIME,
      open_time DATETIME,
      click_time DATETIME
    )`,
    `CREATE TABLE IF NOT EXISTS email_events (
      id ${autoInc},
      campaign_id INT,
      contact_id INT,
      event_type VARCHAR(50) NOT NULL,
      ip_address VARCHAR(45),
      user_agent ${textType},
      device VARCHAR(50),
      browser VARCHAR(50),
      url ${textType},
      timestamp ${timestampType}
    )`,
    `CREATE TABLE IF NOT EXISTS automations (
      id ${autoInc},
      name VARCHAR(255) NOT NULL,
      trigger_type VARCHAR(50) NOT NULL,
      trigger_value VARCHAR(255),
      steps ${textType} NOT NULL,
      is_active TINYINT DEFAULT 1,
      created_at ${timestampType}
    )`,
    `CREATE TABLE IF NOT EXISTS automation_logs (
      id ${autoInc},
      automation_id INT,
      contact_id INT,
      current_step INT DEFAULT 0,
      status VARCHAR(50) DEFAULT 'pending',
      next_run_at DATETIME,
      updated_at ${timestampUpdateType}
    )`,
    `CREATE TABLE IF NOT EXISTS settings (
      setting_key VARCHAR(255) PRIMARY KEY,
      setting_value ${textType} NOT NULL
    )`
  ];

  for (const tableSql of tables) {
    if (isSqlite) {
      await new Promise((resolve, reject) => {
        sqliteDb.run(tableSql, (err) => {
          if (err) {
            console.error('Migration table error: ', tableSql, err);
            return reject(err);
          }
          resolve();
        });
      });
    } else {
      await pool.query(tableSql);
    }
  }
  console.log('Database migrations executed successfully.');
}

module.exports = {
  query,
  initDb
};
