const db = require('../config/db');
const parseUserAgent = require('../utils/useragent');

// Track Email Open (Invisible Pixel)
exports.trackOpen = async (req, res) => {
  try {
    const { campaign_id, contact_id } = req.query;

    if (!campaign_id || !contact_id) {
      return returnTrackingPixel(res);
    }

    const ipAddress = req.ip || req.headers['x-forwarded-for'] || '';
    const userAgent = req.headers['user-agent'] || '';
    const { device, browser } = parseUserAgent(userAgent);
    const timestampStr = new Date().toISOString().slice(0, 19).replace('T', ' ');

    // 1. Log event in email_events
    await db.query(
      `INSERT INTO email_events (campaign_id, contact_id, event_type, ip_address, user_agent, device, browser, timestamp)
       VALUES (?, ?, 'open', ?, ?, ?, ?, ?)`,
      [campaign_id, contact_id, ipAddress, userAgent, device, browser, timestampStr]
    );

    // 2. Update recipient status in campaign_recipients if currently 'sent' (unique open)
    const [recipients] = await db.query(
      'SELECT status FROM campaign_recipients WHERE campaign_id = ? AND contact_id = ?',
      [campaign_id, contact_id]
    );

    if (recipients.length > 0) {
      const currentStatus = recipients[0].status;
      if (currentStatus === 'sent' || currentStatus === 'pending') {
        await db.query(
          'UPDATE campaign_recipients SET status = "opened", open_time = ? WHERE campaign_id = ? AND contact_id = ?',
          [timestampStr, campaign_id, contact_id]
        );

        // Increment campaign open count
        if (Number(campaign_id) > 0) {
          await db.query('UPDATE campaigns SET open_count = open_count + 1 WHERE id = ?', [campaign_id]);
        }
      }
    }

    return returnTrackingPixel(res);
  } catch (err) {
    console.error('Error tracking email open:', err);
    return returnTrackingPixel(res);
  }
};

// Track Link Click & Perform Redirect
exports.trackClick = async (req, res) => {
  let destinationUrl = 'https://example.com';
  try {
    const { campaign_id, contact_id, url } = req.query;

    if (url) {
      destinationUrl = decodeURIComponent(url);
    }

    if (!campaign_id || !contact_id) {
      return res.redirect(destinationUrl);
    }

    const ipAddress = req.ip || req.headers['x-forwarded-for'] || '';
    const userAgent = req.headers['user-agent'] || '';
    const { device, browser } = parseUserAgent(userAgent);
    const timestampStr = new Date().toISOString().slice(0, 19).replace('T', ' ');

    // 1. Log event in email_events
    await db.query(
      `INSERT INTO email_events (campaign_id, contact_id, event_type, ip_address, user_agent, device, browser, url, timestamp)
       VALUES (?, ?, 'click', ?, ?, ?, ?, ?, ?)`,
      [campaign_id, contact_id, ipAddress, userAgent, device, browser, destinationUrl, timestampStr]
    );

    // 2. Update recipient status in campaign_recipients (opened & clicked)
    const [recipients] = await db.query(
      'SELECT status FROM campaign_recipients WHERE campaign_id = ? AND contact_id = ?',
      [campaign_id, contact_id]
    );

    if (recipients.length > 0) {
      const currentStatus = recipients[0].status;
      
      // If they click, we also count it as an open if it wasn't opened/clicked yet
      const needsOpenIncrement = currentStatus === 'sent' || currentStatus === 'pending';
      const needsClickIncrement = currentStatus !== 'clicked';

      await db.query(
        `UPDATE campaign_recipients 
         SET status = "clicked", 
             click_time = ?, 
             open_time = CASE WHEN open_time IS NULL THEN ? ELSE open_time END
         WHERE campaign_id = ? AND contact_id = ?`,
        [timestampStr, timestampStr, campaign_id, contact_id]
      );

      if (Number(campaign_id) > 0) {
        if (needsOpenIncrement) {
          await db.query('UPDATE campaigns SET open_count = open_count + 1 WHERE id = ?', [campaign_id]);
        }
        if (needsClickIncrement) {
          await db.query('UPDATE campaigns SET click_count = click_count + 1 WHERE id = ?', [campaign_id]);
        }
      }
    }

    return res.redirect(destinationUrl);
  } catch (err) {
    console.error('Error tracking email click:', err);
    return res.redirect(destinationUrl);
  }
};

// Fetch Dashboard Aggregated Statistics
exports.getDashboardStats = async (req, res) => {
  try {
    // 1. Total Contacts count
    const [contactsRes] = await db.query('SELECT COUNT(*) as count FROM contacts');
    const totalContacts = contactsRes[0]?.count || 0;

    // 2. Total Campaigns count
    const [campaignsRes] = await db.query('SELECT COUNT(*) as count FROM campaigns');
    const totalCampaigns = campaignsRes[0]?.count || 0;

    // 3. Sent, Opened, Clicked, Bounced totals
    const [metricsRes] = await db.query(
      `SELECT SUM(sent_count) as sent, SUM(open_count) as opened, 
              SUM(click_count) as clicked, SUM(bounce_count) as bounced
       FROM campaigns`
    );
    
    const sent = Number(metricsRes[0]?.sent || 0);
    const opened = Number(metricsRes[0]?.opened || 0);
    const clicked = Number(metricsRes[0]?.clicked || 0);
    const bounced = Number(metricsRes[0]?.bounced || 0);

    // Rates calculation
    const openRate = sent > 0 ? Number(((opened / sent) * 100).toFixed(2)) : 0;
    const clickRate = sent > 0 ? Number(((clicked / sent) * 100).toFixed(2)) : 0;
    const bounceRate = sent > 0 ? Number(((bounced / sent) * 100).toFixed(2)) : 0;

    // 4. Chart 1: Campaign Performance List (Last 5 Campaigns)
    const [performanceCampaigns] = await db.query(
      `SELECT id, name, sent_count, open_count, click_count, bounce_count 
       FROM campaigns WHERE sent_count > 0 ORDER BY id DESC LIMIT 5`
    );

    // 5. Chart 2: Weekly Sending Activity (Emails sent in the last 7 days)
    // Gather timestamps of events or sent_at dates
    // For simplicity, query sent events group by date
    const [weeklyActivity] = await db.query(
      `SELECT DATE(sent_at) as date, COUNT(*) as count 
       FROM campaign_recipients 
       WHERE sent_at IS NOT NULL AND sent_at >= DATE('now', '-7 days')
       GROUP BY DATE(sent_at)
       ORDER BY DATE(sent_at) ASC`
    );

    // Fallback/Simulate weekly array if database date functions differ or return empty
    let chartWeekly = weeklyActivity;
    if (chartWeekly.length === 0) {
      // Return past 7 days with dummy count if database is empty for display
      chartWeekly = Array.from({ length: 7 }).map((_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - (6 - i));
        const dateStr = d.toISOString().split('T')[0];
        return { date: dateStr, count: 0 };
      });
      // Add count from campaigns if any sent
      if (sent > 0) {
        chartWeekly[6].count = sent; // place sent count on today
      }
    }

    return res.status(200).json({
      cards: {
        totalContacts,
        totalCampaigns,
        emailsSent: sent,
        openRate,
        clickRate,
        bounceRate
      },
      charts: {
        campaignPerformance: performanceCampaigns,
        weeklySending: chartWeekly
      }
    });
  } catch (err) {
    console.error('Error fetching dashboard statistics:', err);
    return res.status(500).json({ message: 'Server error retrieving dashboard analytics' });
  }
};

// Fetch Specific Campaign Analytics details
exports.getCampaignAnalytics = async (req, res) => {
  try {
    const { id } = req.params;

    // Fetch campaign details
    const [campaigns] = await db.query(
      `SELECT c.*, t.name as template_name 
       FROM campaigns c 
       LEFT JOIN templates t ON c.template_id = t.id 
       WHERE c.id = ?`,
      [id]
    );

    if (campaigns.length === 0) {
      return res.status(404).json({ message: 'Campaign not found' });
    }

    const campaign = campaigns[0];

    // Fetch device split
    const [devices] = await db.query(
      `SELECT device, COUNT(*) as count FROM email_events 
       WHERE campaign_id = ? AND event_type = 'open' 
       GROUP BY device`,
      [id]
    );

    // Fetch browser split
    const [browsers] = await db.query(
      `SELECT browser, COUNT(*) as count FROM email_events 
       WHERE campaign_id = ? AND event_type = 'open' 
       GROUP BY browser`,
      [id]
    );

    // Fetch click link counts
    const [clicks] = await db.query(
      `SELECT url, COUNT(*) as count FROM email_events 
       WHERE campaign_id = ? AND event_type = 'click' 
       GROUP BY url ORDER BY count DESC`,
      [id]
    );

    // Fetch recent event activities log
    const [activities] = await db.query(
      `SELECT e.event_type, e.timestamp, e.ip_address, e.device, e.browser, e.url, c.name as contact_name, c.email as contact_email
       FROM email_events e
       JOIN contacts c ON e.contact_id = c.id
       WHERE e.campaign_id = ?
       ORDER BY e.id DESC LIMIT 50`,
      [id]
    );

    return res.status(200).json({
      campaign,
      analytics: {
        devices,
        browsers,
        clicks,
        activities
      }
    });
  } catch (err) {
    console.error('Error fetching campaign analytics:', err);
    return res.status(500).json({ message: 'Server error retrieving campaign reports' });
  }
};

// Helper: Response with 1x1 transparent GIF image buffer
function returnTrackingPixel(res) {
  const pixelBase64 = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const pixelBuffer = Buffer.from(pixelBase64, 'base64');
  
  res.writeHead(200, {
    'Content-Type': 'image/gif',
    'Content-Length': pixelBuffer.length,
    'Cache-Control': 'no-store, no-cache, must-revalidate, private'
  });
  return res.end(pixelBuffer);
}
