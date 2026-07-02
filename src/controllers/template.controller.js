const db = require('../config/db');

// Get all templates
exports.getTemplates = async (req, res) => {
  try {
    const [templates] = await db.query('SELECT * FROM templates ORDER BY id DESC');
    return res.status(200).json({ templates });
  } catch (err) {
    console.error('Get templates error:', err);
    return res.status(500).json({ message: 'Server error retrieving email templates' });
  }
};

// Get single template
exports.getTemplateById = async (req, res) => {
  try {
    const { id } = req.params;
    const [templates] = await db.query('SELECT * FROM templates WHERE id = ?', [id]);
    
    if (templates.length === 0) {
      return res.status(404).json({ message: 'Email template not found' });
    }

    return res.status(200).json({ template: templates[0] });
  } catch (err) {
    console.error('Get template error:', err);
    return res.status(500).json({ message: 'Server error retrieving template details' });
  }
};

// Create a new template
exports.createTemplate = async (req, res) => {
  try {
    const { name, subject, html_content } = req.body;

    if (!name || !subject || !html_content) {
      return res.status(400).json({ message: 'Name, subject, and template content are required' });
    }

    const [result] = await db.query(
      'INSERT INTO templates (name, subject, html_content) VALUES (?, ?, ?)',
      [name, subject, html_content]
    );

    return res.status(201).json({
      message: 'Email template created successfully',
      template: { id: result.insertId, name, subject, html_content }
    });
  } catch (err) {
    console.error('Create template error:', err);
    return res.status(500).json({ message: 'Server error creating email template' });
  }
};

// Update template
exports.updateTemplate = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, subject, html_content } = req.body;

    if (!name || !subject || !html_content) {
      return res.status(400).json({ message: 'Name, subject, and template content are required' });
    }

    // Verify template exists
    const [existing] = await db.query('SELECT id FROM templates WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Template not found' });
    }

    await db.query(
      'UPDATE templates SET name = ?, subject = ?, html_content = ? WHERE id = ?',
      [name, subject, html_content, id]
    );

    return res.status(200).json({
      message: 'Template updated successfully',
      template: { id, name, subject, html_content }
    });
  } catch (err) {
    console.error('Update template error:', err);
    return res.status(500).json({ message: 'Server error updating email template' });
  }
};

// Delete template
exports.deleteTemplate = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Verify template exists
    const [existing] = await db.query('SELECT id FROM templates WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Template not found' });
    }

    await db.query('DELETE FROM templates WHERE id = ?', [id]);

    return res.status(200).json({ message: 'Template deleted successfully' });
  } catch (err) {
    console.error('Delete template error:', err);
    return res.status(500).json({ message: 'Server error deleting email template' });
  }
};
