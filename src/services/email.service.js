const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const db = require('../config/db');

// Retrieve SMTP configuration from database
async function getSmtpTransporter() {
  const [rows] = await db.query('SELECT * FROM settings WHERE setting_key LIKE "smtp_%"');
  const settings = {};
  rows.forEach(r => {
    settings[r.setting_key] = r.setting_value;
  });

  // Check if SMTP is configured
  const hasConfig = settings.smtp_host && settings.smtp_user && settings.smtp_pass;

  if (hasConfig) {
    console.log(`Initializing custom SMTP transporter (${settings.smtp_host}:${settings.smtp_port})...`);
    return nodemailer.createTransport({
      host: settings.smtp_host,
      port: Number(settings.smtp_port || 587),
      secure: settings.smtp_secure === 'true',
      auth: {
        user: settings.smtp_user,
        pass: settings.smtp_pass
      }
    });
  } else {
    // If not configured, use sandbox mode (logs to file/console)
    console.log('No SMTP configuration found. Ethereal Email sandbox fallback...');
    return null;
  }
}

// Personalize email body text
function personalizeContent(html, contact, companyName = 'EmailFlow Inc.') {
  let output = html;
  const firstName = contact.name ? contact.name.split(' ')[0] : 'Friend';
  
  // Replacements
  output = output.replace(/\{\{first_name\}\}/g, firstName);
  output = output.replace(/\{\{email\}\}/g, contact.email || '');
  output = output.replace(/\{\{company\}\}/g, contact.company || companyName);
  
  return output;
}

// Inject tracking pixel and click redirects
function injectTracking(html, campaignId, contactId) {
  const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
  
  // 1. Rewrite anchor tags for click tracking (skip anchor hashes and non-http links)
  let trackedHtml = html.replace(/href="((http|https):\/\/[^"]+)"/gi, (match, url) => {
    // Avoid double tracking redirects
    if (url.includes('/api/analytics/track/click')) return match;
    const encodedUrl = encodeURIComponent(url);
    return `href="${baseUrl}/api/analytics/track/click?campaign_id=${campaignId}&contact_id=${contactId}&url=${encodedUrl}"`;
  });

  // 2. Append 1x1 transparent tracking pixel
  const trackingPixel = `<img src="${baseUrl}/api/analytics/track/open?campaign_id=${campaignId}&contact_id=${contactId}" width="1" height="1" style="display:none; width: 0px; height: 0px;" alt="" />`;
  
  // Insert before </body> if present, otherwise append
  if (trackedHtml.includes('</body>')) {
    trackedHtml = trackedHtml.replace('</body>', `${trackingPixel}</body>`);
  } else {
    trackedHtml += trackingPixel;
  }

  return trackedHtml;
}

// Send an individual campaign email
async function sendCampaignEmail(campaign, contact) {
  try {
    const transporter = await getSmtpTransporter();
    
    // Fetch company name setting for variable replacement fallback
    const [compRows] = await db.query('SELECT setting_value FROM settings WHERE setting_key = "company_name"');
    const companyName = compRows[0]?.setting_value || 'EmailFlow Inc.';

    const personalizedSubject = personalizeContent(campaign.subject, contact, companyName);
    const personalizedHtml = personalizeContent(campaign.html_content, contact, companyName);
    const trackedHtml = injectTracking(personalizedHtml, campaign.id, contact.id);

    const mailOptions = {
      from: `"${campaign.sender_name || 'EmailFlow Platform'}" <${campaign.sender_email || 'no-reply@emailflow.com'}>`,
      to: `"${contact.name}" <${contact.email}>`,
      subject: personalizedSubject,
      html: trackedHtml
    };

    if (transporter) {
      // Direct SMTP Dispatch
      const info = await transporter.sendMail(mailOptions);
      console.log(`[SMTP] Sent email to ${contact.email} for campaign: ${campaign.name}`);
      
      const previewUrl = nodemailer.getTestMessageUrl(info);
      if (previewUrl) {
        console.log(`=========================================`);
        console.log(`[ETHEREAL PREVIEW] To: ${contact.email} - URL: ${previewUrl}`);
        console.log(`=========================================`);
        
        // Log to a local preview logs file
        const sandboxLogPath = path.resolve(__dirname, '../../email_sandbox.log');
        const timestamp = new Date().toISOString();
        const logEntry = `[${timestamp}] To: ${contact.email} - Ethereal Preview URL: ${previewUrl}\n`;
        fs.appendFileSync(sandboxLogPath, logEntry);
      }
      
      return { success: true };
    } else {
      // Sandbox Logging Fallback (Writes to email_sandbox.log)
      const sandboxLogPath = path.resolve(__dirname, '../../email_sandbox.log');
      const timestamp = new Date().toISOString();
      const logEntry = `
=========================================
TIMESTAMP: ${timestamp}
CAMPAIGN ID: ${campaign.id} (${campaign.name})
TO: ${contact.name} (${contact.email})
FROM: ${mailOptions.from}
SUBJECT: ${personalizedSubject}
-----------------------------------------
HTML BODY EXCERPT:
${trackedHtml.substring(0, 1000)}...
=========================================
`;
      fs.appendFileSync(sandboxLogPath, logEntry);
      console.log(`[SANDBOX] Logged outbound email to ${contact.email} in "email_sandbox.log"`);
      return { success: true, sandbox: true };
    }
  } catch (err) {
    console.error(`Failed to send email to ${contact.email}:`, err.message);
    return { success: false, error: err.message };
  }
}

module.exports = {
  sendCampaignEmail,
  getSmtpTransporter
};
