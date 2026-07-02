const bcrypt = require('bcryptjs');
const db = require('../config/db');
const nodemailer = require('nodemailer');

async function seedDatabase() {
  try {
    // 1. Seed Admin User if empty
    const [users] = await db.query('SELECT * FROM users LIMIT 1');
    if (users.length === 0) {
      console.log('Seeding default admin user...');
      const hashedPassword = await bcrypt.hash('admin123', 10);
      await db.query(
        'INSERT INTO users (name, email, password) VALUES (?, ?, ?)',
        ['Admin User', 'admin@emailflow.com', hashedPassword]
      );
      console.log('Admin user seeded: admin@emailflow.com / admin123');
    }

    // 2. Seed Settings if empty
    const [settings] = await db.query('SELECT * FROM settings LIMIT 1');
    
    let smtpUser = '';
    let smtpPass = '';

    if (settings.length === 0) {
      console.log('Seeding default SMTP and general settings...');
      
      try {
        console.log('Generating default Ethereal test account credentials...');
        const testAccount = await nodemailer.createTestAccount();
        smtpUser = testAccount.user;
        smtpPass = testAccount.pass;
        console.log(`Successfully generated Ethereal SMTP credentials: ${smtpUser}`);
      } catch (err) {
        console.warn('Could not generate Ethereal credentials dynamically (offline?). Using empty fallbacks.', err.message);
      }

      const defaultSettings = [
        { key: 'smtp_host', value: 'smtp.ethereal.email' },
        { key: 'smtp_port', value: '587' },
        { key: 'smtp_user', value: smtpUser },
        { key: 'smtp_pass', value: smtpPass },
        { key: 'smtp_secure', value: 'false' },
        { key: 'company_name', value: 'EmailFlow Inc.' },
        { key: 'company_logo', value: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=80&h=80&fit=crop' },
        { key: 'timezone', value: 'UTC' }
      ];

      for (const s of defaultSettings) {
        await db.query('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)', [s.key, s.value]);
      }
    } else {
      // If settings exist, verify if smtp_user is empty and update with test credentials if so
      const [smtpUserRows] = await db.query('SELECT setting_value FROM settings WHERE setting_key = "smtp_user"');
      const [smtpPassRows] = await db.query('SELECT setting_value FROM settings WHERE setting_key = "smtp_pass"');
      const currentSmtpUser = smtpUserRows[0]?.setting_value || '';
      const currentSmtpPass = smtpPassRows[0]?.setting_value || '';

      if (!currentSmtpUser || !currentSmtpPass) {
        try {
          console.log('SMTP credentials are empty. Generating Ethereal test account...');
          const testAccount = await nodemailer.createTestAccount();
          await db.query('UPDATE settings SET setting_value = ? WHERE setting_key = "smtp_user"', [testAccount.user]);
          await db.query('UPDATE settings SET setting_value = ? WHERE setting_key = "smtp_pass"', [testAccount.pass]);
          console.log(`SMTP credentials auto-configured with Ethereal test account: ${testAccount.user}`);
        } catch (err) {
          console.warn('Failed to auto-configure Ethereal test account on boot. Continuing with empty credentials.', err.message);
        }
      }
    }

    // 3. Seed Default Templates if empty
    const [templates] = await db.query('SELECT * FROM templates LIMIT 1');
    if (templates.length === 0) {
      console.log('Seeding default template library...');
      const defaultTemplates = [
        {
          name: 'Welcome Email',
          subject: 'Welcome to {{company}}! We\'re glad to have you',
          html_content: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
              <h2 style="color: #4f46e5;">Welcome to the family, {{first_name}}!</h2>
              <p>Hi {{first_name}},</p>
              <p>We are absolutely thrilled to welcome you to <strong>{{company}}</strong>. Our mission is to help you succeed, and we are committed to providing you with the best experience possible.</p>
              <p>To get started, we recommend completing your profile and scheduling a kick-off call with our onboarding team.</p>
              <div style="text-align: center; margin: 30px 0;">
                <a href="https://example.com/get-started" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">Get Started Now</a>
              </div>
              <p>If you have any questions, feel free to reply to this email. We are here to help!</p>
              <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 30px 0;" />
              <p style="font-size: 12px; color: #718096; text-align: center;">You are receiving this email because you subscribed or registered at {{company}}.<br /><a href="https://example.com/unsubscribe">Unsubscribe</a></p>
            </div>
          `
        },
        {
          name: 'Webinar Reminder',
          subject: 'Reminder: Upcoming Webinar - Grow Your Business',
          html_content: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
              <h2 style="color: #2b6cb0;">Don\'t Miss Out, {{first_name}}!</h2>
              <p>Hi {{first_name}},</p>
              <p>This is a quick reminder that our webinar, <strong>"Mastering Customer Retention in 2026"</strong>, is starting soon.</p>
              <div style="background-color: #f7fafc; padding: 15px; border-left: 4px solid #2b6cb0; margin: 20px 0;">
                <p style="margin: 0; font-weight: bold;">Date: Tomorrow</p>
                <p style="margin: 5px 0 0 0;">Time: 3:00 PM EST / 12:00 PM PST</p>
              </div>
              <p>We\'ll cover actionable strategies you can implement immediately to drive growth at {{company}}.</p>
              <div style="text-align: center; margin: 30px 0;">
                <a href="https://example.com/join-webinar" style="background-color: #2b6cb0; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">Save My Seat</a>
              </div>
              <p>We look forward to seeing you there!</p>
              <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 30px 0;" />
              <p style="font-size: 12px; color: #718096; text-align: center;">You are registered for this webinar. If you cannot attend, you can cancel your registration <a href="https://example.com/unsubscribe">here</a>.</p>
            </div>
          `
        },
        {
          name: 'Promotional Offer',
          subject: 'Exclusive: 30% Off for {{company}} Team!',
          html_content: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #faf5ff;">
              <h2 style="color: #6b46c1; text-align: center;">Special Corporate Discount!</h2>
              <p>Hi {{first_name}},</p>
              <p>We love working with teams at <strong>{{company}}</strong>. To show our appreciation, we\'re offering a special <strong>30% discount</strong> on our annual plan, valid for the next 48 hours.</p>
              <div style="text-align: center; margin: 35px 0;">
                <div style="display: inline-block; background-color: white; border: 2px dashed #6b46c1; padding: 15px 30px; font-size: 24px; font-weight: bold; color: #6b46c1; border-radius: 6px; margin-bottom: 15px;">
                  EMAILFLOW30
                </div>
                <br />
                <a href="https://example.com/billing" style="background-color: #6b46c1; color: white; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: bold;">Claim 30% Discount</a>
              </div>
              <p>Simply enter the promo code during checkout. Contact our support if you need any assistance applying it.</p>
              <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 30px 0;" />
              <p style="font-size: 12px; color: #718096; text-align: center;">This discount is exclusive to {{email}} and associated accounts. <a href="https://example.com/unsubscribe">Unsubscribe</a></p>
            </div>
          `
        },
        {
          name: 'Newsletter',
          subject: 'EmailFlow Monthly Digest: Key Industry Updates',
          html_content: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
              <div style="background-color: #4f46e5; color: white; padding: 15px; text-align: center; border-radius: 6px 6px 0 0;">
                <h1 style="margin: 0; font-size: 24px;">EmailFlow Monthly Digest</h1>
              </div>
              <p>Hi {{first_name}},</p>
              <p>Here is your summary of the top news, guides, and tips in email automation for this month.</p>
              <div style="margin: 20px 0;">
                <h3 style="color: #4f46e5; margin-bottom: 5px;">1. The Future of Email Deliverability</h3>
                <p style="margin-top: 0; color: #4a5568;">Learn how new ESP policies affect your sending score and what you can do to maintain high inbox placement rates.</p>
                <a href="https://example.com/blog/deliverability" style="color: #4f46e5; font-weight: bold;">Read More &rarr;</a>
              </div>
              <div style="margin: 20px 0; border-top: 1px solid #edf2f7; padding-top: 15px;">
                <h3 style="color: #4f46e5; margin-bottom: 5px;">2. Automation Strategies That Work</h3>
                <p style="margin-top: 0; color: #4a5568;">Check out our case study on how a SaaS startup used trigger-based drip sequences to lift retention by 20%.</p>
                <a href="https://example.com/blog/automation" style="color: #4f46e5; font-weight: bold;">Read More &rarr;</a>
              </div>
              <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 30px 0;" />
              <p style="font-size: 12px; color: #718096; text-align: center;">You are receiving this because you subscribed to our newsletter at {{company}}.<br /><a href="https://example.com/unsubscribe">Unsubscribe</a></p>
            </div>
          `
        }
      ];

      for (const t of defaultTemplates) {
        await db.query(
          'INSERT INTO templates (name, subject, html_content) VALUES (?, ?, ?)',
          [t.name, t.subject, t.html_content]
        );
      }
      console.log('Templates seeded successfully.');
    }

    // 4. Seed Contacts if empty
    const [contacts] = await db.query('SELECT * FROM contacts LIMIT 1');
    if (contacts.length === 0) {
      console.log('Seeding sample contacts...');
      const sampleContacts = [
        ['Alice Smith', 'alice@acme.com', 'Acme Corp', '123-456-7890', 'VIP,Lead', 'USA'],
        ['Bob Jones', 'bob@globex.org', 'Globex Corp', '987-654-3210', 'Lead,Webinar', 'Canada'],
        ['Charlie Brown', 'charlie@peanuts.com', 'Peanuts Media', '555-0199', 'Customer', 'USA'],
        ['Diana Prince', 'diana@themyscira.gov', 'Justice League', '555-0188', 'VIP,Partner', 'UK'],
        ['Ethan Hunt', 'ethan@imf.org', 'Impossible Mission', '555-9999', 'Webinar,Partner', 'France'],
        ['Fiona Gallagher', 'fiona@chicago.org', 'South Side Pub', '555-8888', 'Lead', 'USA'],
        ['George Dev', 'george@code.in', 'Tech Solutions', '9198765432', 'Developer,Webinar', 'India'],
        ['Hannah Abbott', 'hannah@hogwarts.edu', 'Hufflepuff', '444-1234', 'Student,Lead', 'UK']
      ];

      for (const c of sampleContacts) {
        await db.query(
          'INSERT INTO contacts (name, email, company, phone, tags, country) VALUES (?, ?, ?, ?, ?, ?)',
          c
        );
      }
      console.log('Contacts seeded successfully.');
    }
  } catch (err) {
    console.error('Seeding database failed:', err);
  }
}

module.exports = {
  seedDatabase
};
