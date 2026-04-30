require('dotenv').config();
const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 5000;

// CORS - Επιτρέπει από localhost και από το IP του δικτύου
app.use(cors({
    origin: ['http://localhost:5173', 'http://192.168.1.204:3000', 'http://192.168.1.204:5173'],
    credentials: true
}));

app.use(express.json());

// Session middleware (in-memory - για ανάπτυξη)
app.use(session({
    secret: process.env.SESSION_SECRET || 'agrohelper_secret_key_2026',
    resave: false,
    saveUninitialized: true,
    cookie: {
        maxAge: 1000 * 60 * 60 * 24 * 7, // 7 ημέρες
        httpOnly: true,
        secure: false,
        sameSite: 'lax'
    }
}));

// MongoDB Connection
const uri = process.env.MONGODB_URI;
const client = new MongoClient(uri);

let db;
let usersCollection;
let farmsCollection;
let cropsCollection;
let tasksCollection;

async function connectDB() {
    try {
        await client.connect();
        console.log('✅ Connected to MongoDB Atlas');
        db = client.db('agrohelper');
        usersCollection = db.collection('users');
        farmsCollection = db.collection('farms');
        cropsCollection = db.collection('crops');
        tasksCollection = db.collection('tasks');
        console.log('✅ Collections ready');
    } catch (err) {
        console.error('❌ MongoDB connection error:', err);
        process.exit(1);
    }
}

connectDB();

// ============ CHECK SESSION ============
app.get('/api/check_session', async (req, res) => {
    console.log('Session check - userId:', req.session?.userId);
    
    if (req.session && req.session.userId) {
        try {
            const user = await usersCollection.findOne(
                { _id: new ObjectId(req.session.userId) },
                { projection: { password: 0 } }
            );
            if (user) {
                res.json({ success: true, user });
            } else {
                res.json({ success: false });
            }
        } catch (err) {
            console.error('Check session error:', err);
            res.json({ success: false });
        }
    } else {
        res.json({ success: false });
    }
});

// ============ TEST ============
app.get('/api/test', (req, res) => {
    res.json({ success: true, message: 'Backend is working!' });
});

// ============ REGISTER ============
app.post('/api/register', async (req, res) => {
    try {
        const { full_name, username, email, password, region, phone } = req.body;
        
        const existingUser = await usersCollection.findOne({ $or: [{ username }, { email }] });
        if (existingUser) {
            return res.json({ success: false, error: 'Το username ή email υπάρχει ήδη!' });
        }
        
        const hashedPassword = await bcrypt.hash(password, 10);
        
        const result = await usersCollection.insertOne({
            full_name,
            username,
            email,
            password: hashedPassword,
            region: region || '',
            phone: phone || '',
            default_city: region || 'Athens',
            created_at: new Date()
        });
        
        res.json({ success: true, message: 'Εγγραφή επιτυχής!', userId: result.insertedId });
    } catch (err) {
        console.error('Register error:', err);
        res.json({ success: false, error: err.message });
    }
});

// ============ LOGIN ============
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        
        const user = await usersCollection.findOne({ $or: [{ username }, { email: username }] });
        if (!user) {
            return res.json({ success: false, error: 'Λάθος username/email ή κωδικός!' });
        }
        
        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) {
            return res.json({ success: false, error: 'Λάθος username/email ή κωδικός!' });
        }
        
        // Αποθήκευση session
        req.session.userId = user._id;
        req.session.user = {
            id: user._id,
            username: user.username,
            full_name: user.full_name,
            email: user.email,
            default_city: user.default_city || 'Athens'
        };
        
        console.log('✅ Login successful - session saved for user:', user.username);
        
        res.json({
            success: true,
            user: req.session.user
        });
    } catch (err) {
        console.error('Login error:', err);
        res.json({ success: false, error: err.message });
    }
});

// ============ LOGOUT ============
app.post('/api/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            res.json({ success: false, error: err.message });
        } else {
            res.json({ success: true });
        }
    });
});

// ============ FARMS CRUD ============
app.get('/api/farms', async (req, res) => {
    try {
        const farms = await farmsCollection.find({}).toArray();
        res.json({ success: true, farms });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.get('/api/farms/:id', async (req, res) => {
    try {
        const farm = await farmsCollection.findOne({ _id: new ObjectId(req.params.id) });
        if (farm) {
            res.json({ success: true, farm });
        } else {
            res.json({ success: false, error: 'Δεν βρέθηκε το αγροτεμάχιο' });
        }
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.post('/api/farms', async (req, res) => {
    try {
        const { farm_name, location, area, soil_type, notes, user_id } = req.body;
        const result = await farmsCollection.insertOne({
            farm_name,
            location: location || '',
            area: parseFloat(area),
            soil_type: soil_type || '',
            notes: notes || '',
            user_id: user_id,
            created_at: new Date()
        });
        res.json({ success: true, message: 'Αγροτεμάχιο προστέθηκε', id: result.insertedId });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.put('/api/farms/:id', async (req, res) => {
    try {
        const { farm_name, location, area, soil_type, notes } = req.body;
        await farmsCollection.updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { farm_name, location, area: parseFloat(area), soil_type, notes } }
        );
        res.json({ success: true, message: 'Αγροτεμάχιο ενημερώθηκε' });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.delete('/api/farms/:id', async (req, res) => {
    try {
        await farmsCollection.deleteOne({ _id: new ObjectId(req.params.id) });
        res.json({ success: true, message: 'Αγροτεμάχιο διαγράφηκε' });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

// ============ CROPS CRUD ============
app.get('/api/crops', async (req, res) => {
    try {
        const crops = await cropsCollection.find({}).toArray();
        res.json({ success: true, crops });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.post('/api/crops', async (req, res) => {
    try {
        const { farm_id, crop_name, crop_type, variety, planting_date, expected_harvest, status, notes, user_id } = req.body;
        
        const farm = await farmsCollection.findOne({ _id: new ObjectId(farm_id) });
        if (!farm) {
            return res.json({ success: false, error: 'Μη έγκυρο αγροτεμάχιο' });
        }
        
        const result = await cropsCollection.insertOne({
            farm_id: farm_id,
            crop_name,
            crop_type: crop_type || '',
            variety: variety || '',
            planting_date: planting_date || null,
            expected_harvest: expected_harvest || null,
            status: status || 'active',
            notes: notes || '',
            user_id: user_id,
            created_at: new Date()
        });
        res.json({ success: true, message: 'Καλλιέργεια προστέθηκε', id: result.insertedId });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.put('/api/crops/:id', async (req, res) => {
    try {
        const { farm_id, crop_name, crop_type, variety, planting_date, expected_harvest, status, notes } = req.body;
        await cropsCollection.updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { farm_id, crop_name, crop_type, variety, planting_date, expected_harvest, status, notes } }
        );
        res.json({ success: true, message: 'Καλλιέργεια ενημερώθηκε' });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.delete('/api/crops/:id', async (req, res) => {
    try {
        await cropsCollection.deleteOne({ _id: new ObjectId(req.params.id) });
        res.json({ success: true, message: 'Καλλιέργεια διαγράφηκε' });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

// ============ TASKS CRUD ============
app.get('/api/tasks', async (req, res) => {
    try {
        const tasks = await tasksCollection.find({}).toArray();
        res.json({ success: true, tasks });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.post('/api/tasks', async (req, res) => {
    try {
        const { crop_id, task_type, task_date, description, cost, priority, completed, user_id } = req.body;
        
        const crop = await cropsCollection.findOne({ _id: new ObjectId(crop_id) });
        if (!crop) {
            return res.json({ success: false, error: 'Μη έγκυρη καλλιέργεια' });
        }
        
        const result = await tasksCollection.insertOne({
            crop_id: crop_id,
            task_type,
            task_date,
            description: description || '',
            cost: parseFloat(cost) || 0,
            priority: priority || 'medium',
            completed: completed || false,
            user_id: user_id,
            created_at: new Date()
        });
        res.json({ success: true, message: 'Εργασία προστέθηκε', id: result.insertedId });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.patch('/api/tasks/:id', async (req, res) => {
    try {
        const { completed } = req.body;
        await tasksCollection.updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { completed: completed } }
        );
        res.json({ success: true, message: 'Κατάσταση εργασίας ενημερώθηκε' });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.put('/api/tasks/:id', async (req, res) => {
    try {
        const { crop_id, task_type, task_date, description, cost, priority, completed } = req.body;
        await tasksCollection.updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { crop_id, task_type, task_date, description, cost, priority, completed } }
        );
        res.json({ success: true, message: 'Εργασία ενημερώθηκε' });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

app.delete('/api/tasks/:id', async (req, res) => {
    try {
        await tasksCollection.deleteOne({ _id: new ObjectId(req.params.id) });
        res.json({ success: true, message: 'Εργασία διαγράφηκε' });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

// ============ WEATHER API ============
const OPENWEATHER_API_KEY = process.env.OPENWEATHER_API_KEY || 'c6f36e62d1d0682697361d6c8c309254';

app.get('/api/weather', (req, res) => {
    const city = req.query.city || 'Athens';
    const url = `https://api.openweathermap.org/data/2.5/weather?q=${city},GR&units=metric&appid=${OPENWEATHER_API_KEY}&lang=el`;
    
    https.get(url, (apiRes) => {
        let data = '';
        apiRes.on('data', chunk => data += chunk);
        apiRes.on('end', () => {
            try {
                const weatherData = JSON.parse(data);
                
                if (weatherData.cod !== 200) {
                    throw new Error(weatherData.message);
                }
                
                const weatherIcons = {
                    'Clear': '☀️', 'Clouds': '☁️', 'Rain': '🌧️',
                    'Drizzle': '🌦️', 'Thunderstorm': '⛈️', 'Snow': '❄️',
                    'Mist': '🌫️', 'Smoke': '💨', 'Haze': '🌫️', 'Fog': '🌫️'
                };
                
                const mainWeather = weatherData.weather[0].main;
                const icon = weatherIcons[mainWeather] || '🌤️';
                
                res.json({
                    success: true,
                    weather: {
                        temp: Math.round(weatherData.main.temp),
                        description: weatherData.weather[0].description,
                        icon: icon,
                        city: weatherData.name,
                        humidity: weatherData.main.humidity,
                        wind_speed: Math.round(weatherData.wind.speed * 3.6),
                        feels_like: Math.round(weatherData.main.feels_like),
                        is_real: true
                    }
                });
            } catch (error) {
                console.error('Weather API error:', error);
                res.json({
                    success: false,
                    weather: {
                        temp: 22,
                        description: 'Αίθριος',
                        icon: '☀️',
                        city: 'Αθήνα',
                        humidity: 65,
                        wind_speed: 12,
                        feels_like: 22,
                        is_real: false
                    }
                });
            }
        });
    }).on('error', (error) => {
        console.error('Weather API error:', error);
        res.json({
            success: false,
            weather: {
                temp: 22,
                description: 'Αίθριος',
                icon: '☀️',
                city: 'Αθήνα',
                humidity: 65,
                wind_speed: 12,
                feels_like: 22,
                is_real: false
            }
        });
    });
});

// ============ DASHBOARD STATS ============
app.get('/api/dashboard', async (req, res) => {
    try {
        const farmsCount = await farmsCollection.countDocuments();
        const cropsCount = await cropsCollection.countDocuments();
        const tasksCount = await tasksCollection.countDocuments({ completed: false });
        
        res.json({
            success: true,
            stats: {
                farms: farmsCount,
                crops: cropsCount,
                tasks: tasksCount
            }
        });
    } catch (err) {
        res.json({ success: false, error: err.message });
    }
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Server running on http://0.0.0.0:${PORT}`);
});