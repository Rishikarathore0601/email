const db = require('../config/db');

// Seed a default Welcome Flow if automations are empty
async function ensureDefaultAutomation() {
  try {
    const [rows] = await db.query('SELECT * FROM automations LIMIT 1');
    if (rows.length === 0) {
      console.log('Seeding default Welcome Flow automation...');
      // Find template ID of Welcome Email
      const [templates] = await db.query('SELECT id FROM templates WHERE name = "Welcome Email" LIMIT 1');
      const welcomeTemplateId = templates[0]?.id || 1;

      const steps = [
        { type: 'email', template_id: welcomeTemplateId, delay_hours: 0 }
      ];

      await db.query(
        'INSERT INTO automations (name, trigger_type, trigger_value, steps, is_active) VALUES (?, ?, ?, ?, 1)',
        ['Welcome Onboarding Drip', 'contact_added', '', JSON.stringify(steps)]
      );
      console.log('Default Welcome Flow seeded successfully.');
    }
  } catch (err) {
    console.error('Error seeding default automation flow:', err);
  }
}

// Get all automations
exports.getAutomations = async (req, res) => {
  try {
    await ensureDefaultAutomation();
    const [automations] = await db.query('SELECT * FROM automations ORDER BY id DESC');
    
    // Parse steps JSON string for each automation
    const parsedAutomations = automations.map(a => ({
      ...a,
      steps: JSON.parse(a.steps || '[]')
    }));

    return res.status(200).json({ automations: parsedAutomations });
  } catch (err) {
    console.error('Get automations error:', err);
    return res.status(500).json({ message: 'Server error retrieving automations' });
  }
};

// Create a new automation
exports.createAutomation = async (req, res) => {
  try {
    const { name, trigger_type, trigger_value, steps } = req.body;

    if (!name || !trigger_type || !steps) {
      return res.status(400).json({ message: 'Name, trigger type, and steps are required' });
    }

    const stepsStr = typeof steps === 'string' ? steps : JSON.stringify(steps);

    const [result] = await db.query(
      'INSERT INTO automations (name, trigger_type, trigger_value, steps, is_active) VALUES (?, ?, ?, ?, 1)',
      [name, trigger_type, trigger_value || '', stepsStr]
    );

    return res.status(201).json({
      message: 'Automation rule created successfully',
      automation: {
        id: result.insertId,
        name,
        trigger_type,
        trigger_value,
        steps: JSON.parse(stepsStr)
      }
    });
  } catch (err) {
    console.error('Create automation error:', err);
    return res.status(500).json({ message: 'Server error creating automation rule' });
  }
};

// Update automation toggle active status
exports.toggleAutomationActive = async (req, res) => {
  try {
    const { id } = req.params;
    const { is_active } = req.body;

    await db.query('UPDATE automations SET is_active = ? WHERE id = ?', [is_active ? 1 : 0, id]);
    return res.status(200).json({ message: 'Automation active state toggled successfully' });
  } catch (err) {
    console.error('Toggle automation status error:', err);
    return res.status(500).json({ message: 'Server error toggling active status' });
  }
};

// Delete automation
exports.deleteAutomation = async (req, res) => {
  try {
    const { id } = req.params;
    await db.query('DELETE FROM automations WHERE id = ?', [id]);
    await db.query('DELETE FROM automation_logs WHERE automation_id = ?', [id]);
    return res.status(200).json({ message: 'Automation deleted successfully' });
  } catch (err) {
    console.error('Delete automation error:', err);
    return res.status(500).json({ message: 'Server error deleting automation flow' });
  }
};

// Get automation logs / execution history
exports.getAutomationLogs = async (req, res) => {
  try {
    const [logs] = await db.query(
      `SELECT l.*, a.name as automation_name, c.name as contact_name, c.email as contact_email
       FROM automation_logs l
       JOIN automations a ON l.automation_id = a.id
       JOIN contacts c ON l.contact_id = c.id
       ORDER BY l.id DESC LIMIT 100`
    );

    return res.status(200).json({ logs });
  } catch (err) {
    console.error('Get automation logs error:', err);
    return res.status(500).json({ message: 'Server error retrieving execution logs' });
  }
};
