const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const path = require('path');

// Load environment variables
require('dotenv').config({ path: path.join(__dirname, '../environment.env') });

// Import models
const SuperAdmin = require('../src/models/SuperAdmin');

const generateTestToken = async () => {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGO_URL, {
      dbName: 'Taatom'
    });
    console.log('✅ Connected to MongoDB');

    // Find the first SuperAdmin
    const superAdmin = await SuperAdmin.findOne({ isActive: true });
    
    if (!superAdmin) {
      console.log('❌ No active SuperAdmin found!');
      return;
    }

    console.log(`📊 Found SuperAdmin: ${superAdmin.email}`);

    // Generate a test token (bypass 2FA for testing)
    const testToken = jwt.sign(
      { 
        id: superAdmin._id, 
        email: superAdmin.email 
      },
      (() => {
        const { getJwtSecret } = require('../src/utils/jwtSecret');
        return getJwtSecret();
      })(),
      { expiresIn: '24h' }
    );

    console.log('\n🔑 Test Token Generated:');
    console.log(testToken);
    console.log('\n📝 Instructions:');
    console.log('1. Prefer logging in normally (httpOnly founder_token cookie).');
    console.log('2. For manual API tests only, send: Authorization: Bearer <token>');
    console.log('3. Do NOT store this JWT in localStorage.');

  } catch (error) {
    console.error('❌ Error generating test token:', error);
  } finally {
    await mongoose.disconnect();
    console.log('\n📡 Disconnected from MongoDB');
  }
};

// Run the token generation
generateTestToken();
