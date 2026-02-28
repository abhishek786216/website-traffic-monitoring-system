const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3001;

// Store visitor data in memory for session
let visitors = {};
let totalVisits = 0;
let uniqueUsers = 0;
let currentActiveUsers = new Set();

// Function to generate unique user ID based on browser fingerprint
function generateUserId(ip, userAgent) {
    // Create more robust fingerprint for ANY browser
    const browserInfo = userAgent.toLowerCase();
    let browserType = 'unknown';
    
    if (browserInfo.includes('chrome') && !browserInfo.includes('edg')) browserType = 'chrome';
    else if (browserInfo.includes('firefox')) browserType = 'firefox';
    else if (browserInfo.includes('edge') || browserInfo.includes('edg')) browserType = 'edge';
    else if (browserInfo.includes('safari') && !browserInfo.includes('chrome')) browserType = 'safari';
    else if (browserInfo.includes('opera') || browserInfo.includes('opr')) browserType = 'opera';
    else if (browserInfo.includes('brave')) browserType = 'brave';
    else if (browserInfo.includes('vivaldi')) browserType = 'vivaldi';
    else if (browserInfo.includes('mobile')) browserType = 'mobile';
    else {
        // For unknown browsers, create unique identifier from user agent
        const hash = userAgent.split('').reduce((a, b) => {
            a = ((a << 5) - a) + b.charCodeAt(0);
            return a & a;
        }, 0);
        browserType = 'browser_' + Math.abs(hash % 1000);
    }
    
    // Create unique ID with IP + Browser
    const baseId = `${ip}_${browserType}`;
    return baseId;
}

// Function to check and update active users
function updateActiveUsers(userId, action = 'active') {
    const wasActive = currentActiveUsers.has(userId);
    
    if (action === 'active') {
        if (!wasActive) {
            currentActiveUsers.add(userId);
            console.log(`🟢 USER JOINED: ${userId} (Active Users: ${currentActiveUsers.size})`);
        }
        // Update last activity timestamp
        if (visitors[userId]) {
            visitors[userId].last_activity = new Date();
        }
    } else if (action === 'inactive') {
        if (wasActive) {
            currentActiveUsers.delete(userId);
            console.log(`🔴 USER LEFT: ${userId} (Active Users: ${currentActiveUsers.size})`);
        }
    }
}

// Function to clean inactive users (not active for 15 seconds - very aggressive)
function cleanInactiveUsers() {
    const fifteenSecondsAgo = new Date(Date.now() - 15 * 1000);
    
    for (let userId of [...currentActiveUsers]) {
        if (visitors[userId] && new Date(visitors[userId].last_activity) < fifteenSecondsAgo) {
            updateActiveUsers(userId, 'inactive');
        }
    }
}

// Clean inactive users every 5 seconds for real-time updates
setInterval(cleanInactiveUsers, 5000);

// Serve static files
app.use(express.static('public'));

// Middleware to track visitors
app.use((req, res, next) => {
    const ip = req.ip || req.connection.remoteAddress || req.headers['x-forwarded-for'] || 'unknown';
    const userAgent = req.get('User-Agent') || 'unknown';
    const timestamp = new Date().toISOString();
    const url = req.url;
    
    // Skip tracking for assets
    if (url.includes('favicon') || url.includes('.css') || url.includes('.js') || url.includes('.png') || url.includes('.ico')) {
        return next();
    }
    
    const userId = generateUserId(ip, userAgent);
    const now = new Date();
    
    // Update active users
    updateActiveUsers(userId, 'active');
    
    if (!visitors[userId]) {
        // New unique user
        visitors[userId] = {
            id: userId,
            ip: ip,
            user_agent: userAgent.substring(0, 100),
            first_visit: timestamp,
            visit_count: 1,
            last_activity: now,
            pages_visited: [url],
            sessions: [{
                start: timestamp,
                pages: [url]
            }]
        };
        
        uniqueUsers++;
        totalVisits++;
        
        console.log('🆕 NEW UNIQUE USER');
        console.log(`   User ID: ${userId}`);
        console.log(`   IP: ${ip}`);
        console.log(`   First Visit: ${timestamp}`);
        console.log(`   Page: ${url}`);
        console.log(`   🌐 URL: http://localhost:${PORT}${url}`);
        console.log(`   🟢 Active Users: ${currentActiveUsers.size}`);
        console.log(`   👥 Total Unique Users: ${uniqueUsers}`);
        console.log(`   📈 Total Visits: ${totalVisits}`);
        console.log('----------------------------------------');
    } else {
        // Existing user
        const lastActivity = new Date(visitors[userId].last_activity);
        const timeDiff = (now - lastActivity) / (1000 * 60); // minutes
        
        visitors[userId].last_activity = now;
        
        if (!visitors[userId].pages_visited.includes(url)) {
            visitors[userId].pages_visited.push(url);
        }
        
        // Check if this is a new session (more than 2 minutes gap)
        if (timeDiff > 2) {
            // New session for existing user
            visitors[userId].visit_count++;
            visitors[userId].sessions.push({
                start: timestamp,
                pages: [url]
            });
            totalVisits++;
            
            console.log('🔄 USER RETURNED');
            console.log(`   User ID: ${userId}`);
            console.log(`   IP: ${ip}`);
            console.log(`   Return Visit: ${timestamp}`);
            console.log(`   Page: ${url}`);
            console.log(`   🌐 URL: http://localhost:${PORT}${url}`);
            console.log(`   📊 ${userId} Visit Count: ${visitors[userId].visit_count}`);
            console.log(`   ⏰ Minutes Since Last: ${timeDiff.toFixed(1)}`);
            console.log(`   🟢 Active Users: ${currentActiveUsers.size}`);
            console.log(`   👥 Total Unique Users: ${uniqueUsers}`);
            console.log(`   📈 Total Visits: ${totalVisits}`);
            console.log('----------------------------------------');
        } else if (timeDiff < 0.5) {
            // Same session activity
            console.log(`💤 Same session: ${userId} browsing (Page: ${url})`);
            console.log(`   🟢 Active: ${currentActiveUsers.size} | 👥 Unique: ${uniqueUsers} | 📈 Visits: ${totalVisits}`);
        }
    }
    
    next();
});

// API endpoint to get stats (if needed)
app.get('/api/stats', (req, res) => {
    // Clean inactive users before sending stats
    cleanInactiveUsers();
    
    res.json({
        current_active_users: currentActiveUsers.size,
        total_unique_users: uniqueUsers,
        total_visits: totalVisits,
        last_updated: new Date().toISOString()
    });
});

// Heartbeat endpoint - keeps users active
app.post('/api/heartbeat', (req, res) => {
    const ip = req.ip || req.connection.remoteAddress || req.headers['x-forwarded-for'] || 'unknown';
    const userAgent = req.get('User-Agent') || 'unknown';
    const userId = generateUserId(ip, userAgent);
    
    // Update user activity
    updateActiveUsers(userId, 'active');
    
    res.json({ status: 'ok', active_users: currentActiveUsers.size });
});

// User leaving endpoint
app.post('/api/user-leaving', (req, res) => {
    const ip = req.ip || req.connection.remoteAddress || req.headers['x-forwarded-for'] || 'unknown';
    const userAgent = req.get('User-Agent') || 'unknown';
    const userId = generateUserId(ip, userAgent);
    
    // Mark user as inactive immediately
    updateActiveUsers(userId, 'inactive');
    
    res.json({ status: 'ok', active_users: currentActiveUsers.size });
});

// Start server
app.listen(PORT, () => {
    console.log('🌐 Website Traffic Monitor Started');
    console.log(`📊 Server running at http://localhost:${PORT}`);
    console.log('📝 Visitor logs will appear below:');
    console.log('========================================');
});