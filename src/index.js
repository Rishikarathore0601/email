const app = require('./app');
const db = require('./config/db');
const seeder = require('./utils/seeder');
const cronJobs = require('./jobs/cron');

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    // 1. Initialize Database & Run Migrations
    await db.initDb();
    
    // 2. Seed default data (admin, templates, settings, contacts)
    await seeder.seedDatabase();

    // 3. Start background processes (scheduled campaigns, automation drips)
    cronJobs.startJobs();

    // 4. Start listening
    app.listen(PORT, () => {
      console.log(`===================================================`);
      console.log(`EmailFlow Backend server is running on port ${PORT}`);
      console.log(`Base tracking URL configured: ${process.env.BASE_URL || 'http://localhost:5000'}`);
      console.log(`===================================================`);
    });
  } catch (err) {
    console.error('Fatal: Server startup failed due to database or cron issues:', err);
    process.exit(1);
  }
}

startServer();
