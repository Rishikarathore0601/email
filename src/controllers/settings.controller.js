const nodemailer = require('nodemailer');
const db = require('../config/db');

// Get all settings
exports.getSettings = async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM settings');
    const settings = {};
    rows.forEach(r => {
      settings[r.setting_key] = r.setting_value;
    });

    // Don't return password in plain text if it exists (mask it for security)
    if (settings.smtp_pass) {
      settings.smtp_pass = '••••••••••••';
    }

    return res.status(200).json({ settings });
  } catch (err) {
    console.error('Get settings error:', err);
    return res.status(500).json({ message: 'Server error retrieving configurations' });
  }
};

// Update settings
exports.updateSettings = async (req, res) => {
  try {
    const updates = req.body; // Key-value object, e.g. { smtp_host: '...', company_name: '...' }

    if (!updates || typeof updates !== 'object') {
      return res.status(400).json({ message: 'Settings payload must be a key-value object' });
    }

    for (const [key, value] of Object.entries(updates)) {
      // If password is masked, skip updating it
      if (key === 'smtp_pass' && value === '••••••••••••') {
        continue;
      }

      // Check if setting exists
      const [existing] = await db.query('SELECT * FROM settings WHERE setting_key = ?', [key]);
      if (existing.length > 0) {
        await db.query('UPDATE settings SET setting_value = ? WHERE setting_key = ?', [value, key]);
      } else {
        await db.query('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)', [key, value]);
      }
    }

    return res.status(200).json({ message: 'Settings updated successfully' });
  } catch (err) {
    console.error('Update settings error:', err);
    return res.status(500).json({ message: 'Server error updating configurations' });
  }
};

// Verify SMTP Connection credentials
exports.testSmtpConnection = async (req, res) => {
  try {
    const { smtp_host, smtp_port, smtp_user, smtp_pass, smtp_secure } = req.body;

    if (!smtp_host || !smtp_user || !smtp_pass) {
      return res.status(400).json({ message: 'SMTP Host, Username, and Password are required for verification test.' });
    }

    let actualPass = smtp_pass;
    // If password is masked, retrieve existing from database
    if (smtp_pass === '••••••••••••') {
      const [rows] = await db.query('SELECT setting_value FROM settings WHERE setting_key = "smtp_pass"');
      if (rows.length > 0) {
        actualPass = rows[0].setting_value;
      }
    }

    const port = Number(smtp_port || 587);
    const secure = smtp_secure === 'true' || smtp_secure === true;

    console.log(`Testing SMTP connection to: ${smtp_host}:${port}`);
    const transporter = nodemailer.createTransport({
      host: smtp_host,
      port: port,
      secure: secure,
      auth: {
        user: smtp_user,
        pass: actualPass
      },
      connectTimeout: 8000 // fail fast
    });

    // Run connection test
    await transporter.verify();

    return res.status(200).json({
      success: true,
      message: 'SMTP Connection established successfully! Credentials verified.'
    });
  } catch (err) {
    console.error('SMTP verification failed:', err.message);
    return res.status(400).json({
      success: false,
      message: `SMTP Connection test failed: ${err.message}`
    });
  }
};
