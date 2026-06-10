const express = require('express');
const path = require('path');
const fs = require('fs-extra');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const bodyParser = require('body-parser');

const app = express();
const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const POINTS_FILE = path.join(DATA_DIR, 'points.json');
const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret_in_prod';

app.use(cors());
app.use(bodyParser.json());

async function readJSON(file, fallback){
  try{ return await fs.readJson(file); }catch(e){ return fallback; }
}

async function writeJSON(file, obj){
  await fs.ensureDir(path.dirname(file));
  await fs.writeJson(file, obj, {spaces:2});
}

app.get('/api/ping', (req,res)=> res.json({ok:true}));

// Register (only allowed if no user exists)
app.post('/api/register', async (req,res)=>{
  const users = await readJSON(USERS_FILE, []);
  if(users.length>0) return res.status(403).json({error:'admin already exists'});
  const {username, password} = req.body;
  if(!username || !password) return res.status(400).json({error:'missing fields'});
  const hash = await bcrypt.hash(password, 10);
  users.push({username, passHash: hash});
  await writeJSON(USERS_FILE, users);
  const token = jwt.sign({username}, JWT_SECRET, {expiresIn:'2h'});
  res.json({token});
});

// Login
app.post('/api/login', async (req,res)=>{
  const users = await readJSON(USERS_FILE, []);
  const {username, password} = req.body;
  const user = users.find(u=>u.username===username);
  if(!user) return res.status(401).json({error:'invalid creds'});
  const ok = await bcrypt.compare(password, user.passHash);
  if(!ok) return res.status(401).json({error:'invalid creds'});
  const token = jwt.sign({username}, JWT_SECRET, {expiresIn:'2h'});
  res.json({token});
});

function authMiddleware(req,res,next){
  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if(!m) return res.status(401).json({error:'missing token'});
  const token = m[1];
  try{
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload; next();
  }catch(e){ return res.status(401).json({error:'invalid token'});} 
}

// Points API
app.get('/api/points', async (req,res)=>{
  const points = await readJSON(POINTS_FILE, {type:'FeatureCollection', features:[]});
  res.json(points);
});

app.post('/api/points', authMiddleware, async (req,res)=>{
  const fc = await readJSON(POINTS_FILE, {type:'FeatureCollection', features:[]});
  const feat = req.body;
  if(!feat || !feat.geometry) return res.status(400).json({error:'invalid feature'});
  fc.features.push(feat);
  await writeJSON(POINTS_FILE, fc);
  res.json(feat);
});

app.put('/api/points/:id', authMiddleware, async (req,res)=>{
  const id = Number(req.params.id);
  const fc = await readJSON(POINTS_FILE, {type:'FeatureCollection', features:[]});
  const idx = fc.features.findIndex(f=>Number(f.properties && f.properties.id)===id);
  if(idx===-1) return res.status(404).json({error:'not found'});
  fc.features[idx] = req.body;
  await writeJSON(POINTS_FILE, fc);
  res.json(fc.features[idx]);
});

app.delete('/api/points/:id', authMiddleware, async (req,res)=>{
  const id = Number(req.params.id);
  const fc = await readJSON(POINTS_FILE, {type:'FeatureCollection', features:[]});
  const idx = fc.features.findIndex(f=>Number(f.properties && f.properties.id)===id);
  if(idx===-1) return res.status(404).json({error:'not found'});
  const removed = fc.features.splice(idx,1)[0];
  await writeJSON(POINTS_FILE, fc);
  res.json(removed);
});

// Serve static frontend
app.use(express.static(path.join(__dirname)));

const PORT = process.env.PORT || 3000;
app.listen(PORT, ()=> console.log(`Server running at http://localhost:${PORT}`));
