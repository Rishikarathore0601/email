const db = require('../config/db');

// Get all campaigns
exports.getCampaigns = async (req, res) => {
  try {
    const [campaigns] = await db.query(
      `SELECT c.*, t.name as template_name 
       FROM campaigns c 
       LEFT JOIN templates t ON c.template_id = t.id 
       ORDER BY c.id DESC`
    );
    return res.status(200).json({ campaigns });
  } catch (err) {
    console.error('Get campaigns error:', err);
    return res.status(500).json({ message: 'Server error retrieving campaigns list' });
  }
};

// Get single campaign details
exports.getCampaignById = async (req, res) => {
  try {
    const { id } = req.params;
    const [campaigns] = await db.query(
      `SELECT c.*, t.name as template_name, t.html_content
       FROM campaigns c 
       LEFT JOIN templates t ON c.template_id = t.id 
       WHERE c.id = ?`,
      [id]
    );

    if (campaigns.length === 0) {
      return res.status(404).json({ message: 'Campaign not found' });
    }

    return res.status(200).json({ campaign: campaigns[0] });
  } catch (err) {
    console.error('Get campaign error:', err);
    return res.status(500).json({ message: 'Server error retrieving campaign' });
  }
};

// Create a new campaign (Draft, Schedule, or Send Now)
exports.createCampaign = async (req, res) => {
  try {
    const { 
      name, 
      subject, 
      template_id, 
      sender_name, 
      sender_email, 
      audience, // e.g. { type: 'all' } or { type: 'segment', tags: 'VIP', company: '', country: '', activity: '', campaignId: '' }
      scheduled_at, 
      action // 'send_now', 'schedule', 'save_draft'
    } = req.body;

    if (!name || !subject || !template_id) {
      return res.status(400).json({ message: 'Name, subject, and email template are required' });
    }

    // Determine target status
    let status = 'draft';
    if (action === 'send_now') status = 'running';
    else if (action === 'schedule') status = 'scheduled';

    const scheduledDate = scheduled_at ? new Date(scheduled_at).toISOString().slice(0, 19).replace('T', ' ') : null;

    // 1. Save Campaign entry
    const [campaignResult] = await db.query(
      `INSERT INTO campaigns (name, subject, template_id, status, scheduled_at, sent_count, open_count, click_count, bounce_count) 
       VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0)`,
      [name, subject, template_id, status, scheduledDate]
    );

    const campaignId = campaignResult.insertId;

    // 2. Resolve audience contacts and insert into recipients queue
    if (action === 'send_now' || action === 'schedule') {
      const contactIds = await resolveAudienceContacts(audience);
      
      if (contactIds.length === 0) {
        // Revert status to draft if no recipients are found
        await db.query('UPDATE campaigns SET status = "draft" WHERE id = ?', [campaignId]);
        return res.status(400).json({ 
          message: 'Target audience resolved to 0 contacts. Campaign saved as draft instead.',
          campaignId
        });
      }

      // Insert recipients in bulk
      for (const contactId of contactIds) {
        await db.query(
          'INSERT INTO campaign_recipients (campaign_id, contact_id, status) VALUES (?, ?, "pending")',
          [campaignId, contactId]
        );
      }
    }

    return res.status(201).json({
      message: action === 'send_now' ? 'Campaign initiated and bulk sending queued' : 'Campaign saved successfully',
      campaignId
    });
  } catch (err) {
    console.error('Create campaign error:', err);
    return res.status(500).json({ message: 'Server error creating campaign' });
  }
};

// Delete a campaign
exports.deleteCampaign = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Verify campaign exists
    const [existing] = await db.query('SELECT id FROM campaigns WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Campaign not found' });
    }

    await db.query('DELETE FROM campaigns WHERE id = ?', [id]);
    await db.query('DELETE FROM campaign_recipients WHERE campaign_id = ?', [id]);
    await db.query('DELETE FROM email_events WHERE campaign_id = ?', [id]);

    return res.status(200).json({ message: 'Campaign deleted successfully' });
  } catch (err) {
    console.error('Delete campaign error:', err);
    return res.status(500).json({ message: 'Server error deleting campaign' });
  }
};

// Resolves audience segment specifications into a flat list of Contact IDs
async function resolveAudienceContacts(audience) {
  if (!audience || audience.type === 'all') {
    const [contacts] = await db.query('SELECT id FROM contacts');
    return contacts.map(c => c.id);
  }

  // Segment mode: assemble dynamic queries
  const { tags, company, country, activity, campaignId } = audience;
  let queryParams = [];
  let whereClauses = [];

  if (tags) {
    const tagList = tags.split(',').map(t => t.trim()).filter(Boolean);
    const tagClauses = tagList.map(() => 'tags LIKE ?');
    whereClauses.push(`(${tagClauses.join(' OR ')})`);
    tagList.forEach(t => queryParams.push(`%${t}%`));
  }

  if (company) {
    whereClauses.push('company = ?');
    queryParams.push(company);
  }

  if (country) {
    whereClauses.push('country = ?');
    queryParams.push(country);
  }

  if (activity && campaignId) {
    if (activity === 'opened') {
      whereClauses.push('id IN (SELECT contact_id FROM campaign_recipients WHERE campaign_id = ? AND (status = "opened" OR status = "clicked"))');
      queryParams.push(campaignId);
    } else if (activity === 'clicked') {
      whereClauses.push('id IN (SELECT contact_id FROM campaign_recipients WHERE campaign_id = ? AND status = "clicked")');
      queryParams.push(campaignId);
    } else if (activity === 'not_opened') {
      whereClauses.push('id IN (SELECT contact_id FROM campaign_recipients WHERE campaign_id = ? AND status NOT IN ("opened", "clicked"))');
      queryParams.push(campaignId);
    }
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const selectSql = `SELECT id FROM contacts ${whereSql}`;
  
  const [contacts] = await db.query(selectSql, queryParams);
  return contacts.map(c => c.id);
}
