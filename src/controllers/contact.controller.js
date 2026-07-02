const db = require('../config/db');

// Get all contacts with filtering, searching, segmentation, and pagination
exports.getContacts = async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 10, 
      search = '', 
      tags = '', 
      company = '', 
      country = '',
      activity = '', // 'opened', 'clicked', 'not_opened'
      campaignId = '' // campaign ID associated with activity
    } = req.query;

    const offset = (page - 1) * limit;
    let queryParams = [];
    let whereClauses = [];

    // 1. Basic Text Search (name, email, company, phone, tags)
    if (search) {
      whereClauses.push('(name LIKE ? OR email LIKE ? OR company LIKE ? OR phone LIKE ? OR tags LIKE ?)');
      const searchParam = `%${search}%`;
      queryParams.push(searchParam, searchParam, searchParam, searchParam, searchParam);
    }

    // 2. Tag Filter
    if (tags) {
      const tagList = tags.split(',').map(t => t.trim()).filter(Boolean);
      const tagClauses = tagList.map(() => 'tags LIKE ?');
      whereClauses.push(`(${tagClauses.join(' OR ')})`);
      tagList.forEach(t => queryParams.push(`%${t}%`));
    }

    // 3. Company Filter
    if (company) {
      whereClauses.push('company = ?');
      queryParams.push(company);
    }

    // 4. Country Filter
    if (country) {
      whereClauses.push('country = ?');
      queryParams.push(country);
    }

    // 5. Campaign Activity Filter (segmentation)
    if (activity && campaignId) {
      if (activity === 'opened') {
        whereClauses.push('id IN (SELECT contact_id FROM campaign_recipients WHERE campaign_id = ? AND (status = "opened" OR status = "clicked"))');
        queryParams.push(campaignId);
      } else if (activity === 'clicked') {
        whereClauses.push('id IN (SELECT contact_id FROM campaign_recipients WHERE campaign_id = ? AND status = "clicked")');
        queryParams.push(campaignId);
      } else if (activity === 'not_opened') {
        // Did not open means: was sent the email (exists in campaign_recipients) but status is NOT opened or clicked
        whereClauses.push('id IN (SELECT contact_id FROM campaign_recipients WHERE campaign_id = ? AND status NOT IN ("opened", "clicked"))');
        queryParams.push(campaignId);
      }
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    // Get total count for pagination
    const countSql = `SELECT COUNT(*) as total FROM contacts ${whereSql}`;
    const [countRows] = await db.query(countSql, queryParams);
    const totalContacts = countRows[0]?.total || 0;

    // Get paginated contacts
    // SQLite uses LIMIT/OFFSET, MySQL does too
    const selectSql = `SELECT * FROM contacts ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`;
    
    // Convert limit/offset to numbers for mysql/sqlite binding safety
    const [contacts] = await db.query(selectSql, [...queryParams, Number(limit), Number(offset)]);

    return res.status(200).json({
      contacts,
      pagination: {
        total: totalContacts,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(totalContacts / limit)
      }
    });
  } catch (err) {
    console.error('Get contacts error:', err);
    return res.status(500).json({ message: 'Server error retrieving contacts' });
  }
};

// Retrieve distinct metadata fields to populate segment selectors
exports.getSegmentsMetadata = async (req, res) => {
  try {
    // Fetch unique tags, companies, and countries
    const [contacts] = await db.query('SELECT tags, company, country FROM contacts');
    
    const tagsSet = new Set();
    const companiesSet = new Set();
    const countriesSet = new Set();

    contacts.forEach(c => {
      if (c.company) companiesSet.add(c.company);
      if (c.country) countriesSet.add(c.country);
      if (c.tags) {
        c.tags.split(',').forEach(t => {
          const trimmed = t.trim();
          if (trimmed) tagsSet.add(trimmed);
        });
      }
    });

    const [campaigns] = await db.query('SELECT id, name, subject FROM campaigns ORDER BY id DESC');

    return res.status(200).json({
      tags: Array.from(tagsSet),
      companies: Array.from(companiesSet),
      countries: Array.from(countriesSet),
      campaigns: campaigns
    });
  } catch (err) {
    console.error('Segments metadata error:', err);
    return res.status(500).json({ message: 'Server error retrieving segments filters metadata' });
  }
};

// Add a single contact
exports.addContact = async (req, res) => {
  try {
    const { name, email, company, phone, tags, country } = req.body;

    if (!name || !email) {
      return res.status(400).json({ message: 'Name and email are required fields' });
    }

    // Check duplicate
    const [existing] = await db.query('SELECT * FROM contacts WHERE email = ?', [email]);
    if (existing.length > 0) {
      return res.status(400).json({ message: 'Contact with this email already exists' });
    }

    const [result] = await db.query(
      'INSERT INTO contacts (name, email, company, phone, tags, country) VALUES (?, ?, ?, ?, ?, ?)',
      [name, email, company || '', phone || '', tags || '', country || '']
    );

    // Automation Trigger: Check if a workflow is triggered on "contact_added"
    const contactId = result.insertId;
    triggerWelcomeAutomation(contactId);

    return res.status(201).json({
      message: 'Contact added successfully',
      contact: { id: contactId, name, email, company, phone, tags, country }
    });
  } catch (err) {
    console.error('Add contact error:', err);
    return res.status(500).json({ message: 'Server error adding contact' });
  }
};

// Edit a contact
exports.editContact = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, company, phone, tags, country } = req.body;

    if (!name || !email) {
      return res.status(400).json({ message: 'Name and email are required fields' });
    }

    // Check duplicate email (excluding this contact)
    const [existing] = await db.query('SELECT * FROM contacts WHERE email = ? AND id != ?', [email, id]);
    if (existing.length > 0) {
      return res.status(400).json({ message: 'Another contact with this email already exists' });
    }

    await db.query(
      'UPDATE contacts SET name = ?, email = ?, company = ?, phone = ?, tags = ?, country = ? WHERE id = ?',
      [name, email, company || '', phone || '', tags || '', country || '', id]
    );

    return res.status(200).json({
      message: 'Contact updated successfully',
      contact: { id, name, email, company, phone, tags, country }
    });
  } catch (err) {
    console.error('Edit contact error:', err);
    return res.status(500).json({ message: 'Server error updating contact' });
  }
};

// Delete a single contact
exports.deleteContact = async (req, res) => {
  try {
    const { id } = req.params;
    await db.query('DELETE FROM contacts WHERE id = ?', [id]);
    await db.query('DELETE FROM campaign_recipients WHERE contact_id = ?', [id]);
    return res.status(200).json({ message: 'Contact deleted successfully' });
  } catch (err) {
    console.error('Delete contact error:', err);
    return res.status(500).json({ message: 'Server error deleting contact' });
  }
};

// Bulk Delete contacts
exports.bulkDeleteContacts = async (req, res) => {
  try {
    const { ids } = req.body; // array of contact IDs

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ message: 'Contact IDs array is required' });
    }

    const placeholders = ids.map(() => '?').join(',');
    
    await db.query(`DELETE FROM contacts WHERE id IN (${placeholders})`, ids);
    await db.query(`DELETE FROM campaign_recipients WHERE contact_id IN (${placeholders})`, ids);

    return res.status(200).json({ message: `Successfully deleted ${ids.length} contacts` });
  } catch (err) {
    console.error('Bulk delete error:', err);
    return res.status(500).json({ message: 'Server error during bulk delete' });
  }
};

// Import contacts from CSV text
exports.importCSV = async (req, res) => {
  try {
    const { csvContent } = req.body;

    if (!csvContent) {
      return res.status(400).json({ message: 'CSV content is required' });
    }

    // Parse CSV simple parser
    const lines = csvContent.split(/\r?\n/).filter(line => line.trim() !== '');
    if (lines.length < 2) {
      return res.status(400).json({ message: 'CSV must contain headers and at least one contact row' });
    }

    // Parse headers
    // Helper to clean quotes and whitespace
    const cleanCell = cell => cell ? cell.replace(/^["']|["']$/g, '').trim() : '';
    
    // Handle comma split safely (basic CSV split supporting double quotes containing commas)
    const splitCSVLine = (line) => {
      const result = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          result.push(current);
          current = '';
        } else {
          current += char;
        }
      }
      result.push(current);
      return result.map(cleanCell);
    };

    const headers = splitCSVLine(lines[0]);
    
    // Map headers to fields
    const nameIdx = headers.findIndex(h => h.toLowerCase() === 'name');
    const emailIdx = headers.findIndex(h => h.toLowerCase() === 'email');
    const companyIdx = headers.findIndex(h => h.toLowerCase() === 'company');
    const phoneIdx = headers.findIndex(h => h.toLowerCase() === 'phone');
    const tagsIdx = headers.findIndex(h => h.toLowerCase() === 'tags');
    const countryIdx = headers.findIndex(h => h.toLowerCase() === 'country');

    if (nameIdx === -1 || emailIdx === -1) {
      return res.status(400).json({ message: 'CSV must contain "name" and "email" headers' });
    }

    let successCount = 0;
    let updateCount = 0;

    for (let i = 1; i < lines.length; i++) {
      const row = splitCSVLine(lines[i]);
      if (row.length < 2) continue; // skip blank rows

      const name = row[nameIdx] || '';
      const email = row[emailIdx] || '';
      const company = companyIdx !== -1 ? row[companyIdx] || '' : '';
      const phone = phoneIdx !== -1 ? row[phoneIdx] || '' : '';
      const tags = tagsIdx !== -1 ? row[tagsIdx] || '' : '';
      const country = countryIdx !== -1 ? row[countryIdx] || '' : '';

      if (!name || !email) continue; // skip records with missing fields

      // Check if contact already exists
      const [existing] = await db.query('SELECT id FROM contacts WHERE email = ?', [email]);
      
      if (existing.length > 0) {
        // Update existing contact details
        const contactId = existing[0].id;
        await db.query(
          'UPDATE contacts SET name = ?, company = ?, phone = ?, tags = ?, country = ? WHERE id = ?',
          [name, company, phone, tags, country, contactId]
        );
        updateCount++;
      } else {
        // Insert new contact
        const [insertRes] = await db.query(
          'INSERT INTO contacts (name, email, company, phone, tags, country) VALUES (?, ?, ?, ?, ?, ?)',
          [name, email, company, phone, tags, country]
        );
        successCount++;
        
        // Trigger Welcome Automation for new contact
        triggerWelcomeAutomation(insertRes.insertId);
      }
    }

    return res.status(200).json({
      message: `CSV import completed: ${successCount} contacts created, ${updateCount} contacts updated.`
    });
  } catch (err) {
    console.error('Import CSV error:', err);
    return res.status(500).json({ message: 'Server error importing CSV file content' });
  }
};

// Export contacts as CSV format text
exports.exportCSV = async (req, res) => {
  try {
    const [contacts] = await db.query('SELECT name, email, company, phone, tags, country FROM contacts ORDER BY id DESC');
    
    let csv = 'name,email,company,phone,tags,country\n';
    
    contacts.forEach(c => {
      // Escape cell strings with quotes if they contain commas
      const escapeCell = (val) => {
        if (!val) return '""';
        const str = String(val).replace(/"/g, '""');
        return `"${str}"`;
      };
      
      csv += `${escapeCell(c.name)},${escapeCell(c.email)},${escapeCell(c.company)},${escapeCell(c.phone)},${escapeCell(c.tags)},${escapeCell(c.country)}\n`;
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=contacts.csv');
    return res.status(200).send(csv);
  } catch (err) {
    console.error('Export CSV error:', err);
    return res.status(500).json({ message: 'Server error exporting CSV file content' });
  }
};

// Background automation triggers helper
async function triggerWelcomeAutomation(contactId) {
  try {
    // Find active automation with trigger_type = 'contact_added'
    const [automations] = await db.query('SELECT * FROM automations WHERE trigger_type = "contact_added" AND is_active = 1');
    
    for (const auto of automations) {
      // Check if this contact has already run this automation
      const [existingLogs] = await db.query('SELECT * FROM automation_logs WHERE automation_id = ? AND contact_id = ?', [auto.id, contactId]);
      if (existingLogs.length > 0) continue;

      const steps = JSON.parse(auto.steps);
      if (!steps || steps.length === 0) continue;

      // Register first step execution delay
      const firstStep = steps[0];
      const delayHours = Number(firstStep.delay_hours || 0);
      
      // Calculate execution date
      const nextRun = new Date();
      nextRun.setHours(nextRun.getHours() + delayHours);
      
      const nextRunStr = nextRun.toISOString().slice(0, 19).replace('T', ' ');

      // Insert log
      await db.query(
        'INSERT INTO automation_logs (automation_id, contact_id, current_step, status, next_run_at) VALUES (?, ?, ?, ?, ?)',
        [auto.id, contactId, 0, 'pending', nextRunStr]
      );
      
      console.log(`Triggered automation "${auto.name}" (ID: ${auto.id}) for contact ID: ${contactId}. Next run: ${nextRunStr}`);
    }
  } catch (err) {
    console.error('Error triggering welcome automation:', err);
  }
}
