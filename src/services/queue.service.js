const db = require('../config/db');
const emailService = require('./email.service');

// Process all active campaign tasks
async function processQueue() {
  try {
    // 1. Activate scheduled campaigns that have reached their trigger time
    const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
    
    // SQLite: scheduled_at <= datetime('now')
    // MySQL: scheduled_at <= NOW()
    // A standard datetime comparison works if formats match
    const selectSchedSql = 'SELECT id FROM campaigns WHERE status = "scheduled" AND scheduled_at <= ?';
    const [scheduledCampaigns] = await db.query(selectSchedSql, [nowStr]);

    for (const c of scheduledCampaigns) {
      console.log(`Activating scheduled campaign ID: ${c.id}`);
      await db.query('UPDATE campaigns SET status = "running" WHERE id = ?', [c.id]);
    }

    // 2. Process campaigns in "running" state
    const [runningCampaigns] = await db.query(
      `SELECT c.*, t.html_content 
       FROM campaigns c 
       LEFT JOIN templates t ON c.template_id = t.id 
       WHERE c.status = "running"`
    );

    if (runningCampaigns.length === 0) {
      return;
    }

    console.log(`Processing ${runningCampaigns.length} running campaigns...`);

    const BATCH_SIZE = 10; // sending 10 emails per campaign per cron tick to throttle

    for (const campaign of runningCampaigns) {
      // Find pending recipients
      const [recipients] = await db.query(
        `SELECT cr.id as recipient_row_id, cr.contact_id, c.name, c.email, c.company, c.phone, c.tags 
         FROM campaign_recipients cr 
         JOIN contacts c ON cr.contact_id = c.id 
         WHERE cr.campaign_id = ? AND cr.status = "pending" 
         LIMIT ?`,
        [campaign.id, BATCH_SIZE]
      );

      if (recipients.length === 0) {
        // No more pending recipients, complete the campaign
        console.log(`Campaign "${campaign.name}" (ID: ${campaign.id}) has completed sending.`);
        await db.query('UPDATE campaigns SET status = "completed" WHERE id = ?', [campaign.id]);
        continue;
      }

      console.log(`Sending batch of ${recipients.length} emails for Campaign ID: ${campaign.id}`);

      for (const rec of recipients) {
        // Send email
        const sendResult = await emailService.sendCampaignEmail(campaign, rec);
        const sendTimeStr = new Date().toISOString().slice(0, 19).replace('T', ' ');

        if (sendResult.success) {
          // Update recipient log to 'sent'
          await db.query(
            'UPDATE campaign_recipients SET status = "sent", sent_at = ? WHERE id = ?',
            [sendTimeStr, rec.recipient_row_id]
          );
          // Increment sent_count on campaign
          await db.query(
            'UPDATE campaigns SET sent_count = sent_count + 1 WHERE id = ?',
            [campaign.id]
          );
        } else {
          // Update recipient log to 'failed' (bounce)
          await db.query(
            'UPDATE campaign_recipients SET status = "failed" WHERE id = ?',
            [rec.recipient_row_id]
          );
          // Increment bounce_count on campaign
          await db.query(
            'UPDATE campaigns SET bounce_count = bounce_count + 1 WHERE id = ?',
            [campaign.id]
          );
        }
      }
    }
  } catch (err) {
    console.error('Error during queue execution:', err);
  }
}

module.exports = {
  processQueue
};
