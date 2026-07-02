const cron = require('node-cron');
const queueService = require('../services/queue.service');
const db = require('../config/db');
const emailService = require('../services/email.service');

// Start background jobs
function startJobs() {
  console.log('Background jobs scheduling started.');
  
  // 1. Process Campaign Queue (Scheduled + Active Bulk Sends) every 10 seconds
  setInterval(async () => {
    try {
      await queueService.processQueue();
    } catch (err) {
      console.error('Error running queue intervals:', err.message);
    }
  }, 10000);

  // 2. Process Automation Drips every 15 seconds
  setInterval(async () => {
    try {
      await processAutomationDrips();
    } catch (err) {
      console.error('Error running automation drip intervals:', err.message);
    }
  }, 15000);
}

// Executes queued automation steps
async function processAutomationDrips() {
  const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
  
  // Find pending logs that are due
  const [pendingLogs] = await db.query(
    `SELECT l.*, a.steps, a.name as auto_name, c.email, c.name as contact_name 
     FROM automation_logs l
     JOIN automations a ON l.automation_id = a.id
     JOIN contacts c ON l.contact_id = c.id
     WHERE l.status = "pending" AND l.next_run_at <= ? AND a.is_active = 1`,
    [nowStr]
  );

  if (pendingLogs.length === 0) {
    return;
  }

  console.log(`Processing ${pendingLogs.length} pending automation drip steps...`);

  for (const log of pendingLogs) {
    try {
      const steps = JSON.parse(log.steps);
      const stepIdx = log.current_step;
      const step = steps[stepIdx];

      if (!step) {
        // No step found, complete log
        await db.query('UPDATE automation_logs SET status = "completed" WHERE id = ?', [log.id]);
        continue;
      }

      if (step.type === 'email') {
        // Send email step
        const templateId = step.template_id;
        
        // Fetch template
        const [templates] = await db.query('SELECT * FROM templates WHERE id = ?', [templateId]);
        if (templates.length > 0) {
          const template = templates[0];
          
          // Construct a mock campaign object to reuse our email sending helper
          const mockCampaign = {
            id: 0, // 0 indicates automation trigger
            name: `${log.auto_name} - Step ${stepIdx + 1}`,
            subject: template.subject,
            html_content: template.html_content,
            sender_name: 'Automation Flow',
            sender_email: 'automation@emailflow.com'
          };

          const contact = {
            id: log.contact_id,
            name: log.contact_name,
            email: log.email
          };

          // Send
          const result = await emailService.sendCampaignEmail(mockCampaign, contact);
          
          // Log dispatch event in campaign recipients so it shows in analytics with campaign_id = 0
          const sendTimeStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
          await db.query(
            'INSERT INTO campaign_recipients (campaign_id, contact_id, status, sent_at) VALUES (?, ?, ?, ?)',
            [0, contact.id, result.success ? 'sent' : 'failed', sendTimeStr]
          );
        }
      }

      // Progress to next step
      const nextStepIdx = stepIdx + 1;
      
      if (nextStepIdx < steps.length) {
        // Setup next step
        const nextStep = steps[nextStepIdx];
        const delayHours = Number(nextStep.delay_hours || 0);
        
        const nextRun = new Date();
        nextRun.setHours(nextRun.getHours() + delayHours);
        const nextRunStr = nextRun.toISOString().slice(0, 19).replace('T', ' ');

        await db.query(
          'UPDATE automation_logs SET current_step = ?, next_run_at = ?, status = "pending" WHERE id = ?',
          [nextStepIdx, nextRunStr, log.id]
        );
        console.log(`Automation log ID ${log.id} moved to step ${nextStepIdx + 1}. Next run: ${nextRunStr}`);
      } else {
        // All steps finished
        await db.query('UPDATE automation_logs SET status = "completed" WHERE id = ?', [log.id]);
        console.log(`Automation log ID ${log.id} successfully completed all workflow steps.`);
      }
    } catch (err) {
      console.error(`Error processing automation log ID ${log.id}:`, err.message);
      await db.query('UPDATE automation_logs SET status = "failed" WHERE id = ?', [log.id]);
    }
  }
}

module.exports = {
  startJobs
};
