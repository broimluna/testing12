import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import { GameServer } from './modules/GameServer.js';
import { initAuthSchema, registerUser, authenticate } from './modules/authDB.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('[server] cwd=', process.cwd());
console.log('[server] __dirname=', __dirname);

await initAuthSchema().catch(e => {
    console.error('[server] DB init failed', e);
    process.exit(1);
});

const app = express();

// Basic request log (helps confirm if anything hits :3000)
app.use((req,res,next)=>{
    console.log('[http]', req.method, req.url);
    next();
});

// CORS (broader while debugging)
app.use((req,res,next)=>{
    res.header('Access-Control-Allow-Origin','https://broimluna.github.io');
    res.header('Access-Control-Allow-Headers','Content-Type');
    res.header('Access-Control-Allow-Methods','GET,POST,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(200);
    next();
});

app.use(express.json());
app.use(express.static(path.join(__dirname, '/../')));

// Health + method guidance
app.get('/api/health', (req,res)=> res.json({ ok:true, time:Date.now() }));
app.get('/api/login', (req,res)=> res.status(405).json({ ok:false, reason:'Use POST /api/login with JSON {username,password}' }));
app.get('/api/register', (req,res)=> res.status(405).json({ ok:false, reason:'Use POST /api/register' }));

function validUser(u){ return typeof u === 'string' && /^[A-Za-z0-9_]{3,20}$/.test(u); }
function validPass(p){ return typeof p === 'string' && p.length >= 4 && p.length <= 64; }
function genGuest(id){ return 'Guest' + (id||'').slice(0,5); }

app.post('/api/register', async (req,res) => {
    const { username, password } = req.body || {};
    if (!validUser(username) || !validPass(password)) return res.status(400).json({ ok:false, reason:'Invalid' });
    const r = await registerUser(username, password);
    res.status(r.success?200:400).json({ ok:r.success, reason:r.reason });
});

app.post('/api/login', async (req,res) => {
    const { username, password } = req.body || {};
    if (!validUser(username) || !validPass(password)) return res.status(400).json({ ok:false, reason:'Invalid' });
    const r = await authenticate(username, password);
    res.status(r.success?200:400).json({ ok:r.success, reason:r.reason });
});

const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: ['http://localhost','http://127.0.0.1'], methods: ['GET','POST'] }
});

const gameServer = new GameServer(io);
const PORT = process.env.PORT || 3000;

io.on('connection', (socket) => {
    console.log('[socket] connect', socket.id);
    socket.data.authed = false;

    socket.on('register', async ({ username, password }, cb) => {
        if (!validUser(username) || !validPass(password)) return cb?.({ ok:false, reason:'Invalid' });
        const r = await registerUser(username, password);
        cb?.({ ok:r.success, reason:r.reason });
    });

    socket.on('login', async ({ username, password }, cb) => {
        if (!validUser(username) || !validPass(password)) return cb?.({ ok:false, reason:'Invalid input' });
        const r = await authenticate(username, password);
        if (!r.success) return cb?.({ ok:false, reason:r.reason });
        socket.data.authed = true;
        socket.data.username = username;
        const pl = gameServer.addPlayer(socket.id);
        pl.name = username;
        socket.emit('gameState', {
            playerId: pl.id,
            currentRoom: pl.currentRoom,
            players: gameServer.getPlayersInRoom(pl.currentRoom)
        });
        gameServer.rooms.get(pl.currentRoom).broadcast('playerJoined', pl.toJSON(), pl.id);
        cb?.({ ok:true });
    });

    socket.on('guest', (cb) => {
        if (socket.data.authed) return cb?.({ ok:false, reason:'Already authed' });
        socket.data.authed = true;
        const pl = gameServer.addPlayer(socket.id);
        pl.name = genGuest(socket.id);
        socket.emit('gameState', {
            playerId: pl.id,
            currentRoom: pl.currentRoom,
            players: gameServer.getPlayersInRoom(pl.currentRoom)
        });
        gameServer.rooms.get(pl.currentRoom).broadcast('playerJoined', pl.toJSON(), pl.id);
        cb?.({ ok:true });
    });

    socket.on('setName', ({ name }) => {
        if (!socket.data.authed) return;
        if (!validUser(name)) return socket.emit('nameRejected', { reason:'Invalid name' });
        const p = gameServer.players.get(socket.id);
        if (!p) return;
        p.name = name;
        gameServer.rooms.get(p.currentRoom).broadcast('playerRenamed', { playerId: p.id, name });
        socket.emit('nameAccepted', { name });
    });

    socket.on('playerMove', data => socket.data.authed && gameServer.updatePlayerPosition(socket.id, data));
    socket.on('switchRoom', (data, cb) => {
        if (!socket.data.authed) return cb?.({ success:false, error:'Not authed' });
        const target = data?.targetRoom;
        const ok = gameServer.movePlayerToRoom(socket.id, target);
        if (!ok) return cb?.({ success:false, error:'Move failed' });
        // Ack now also includes fromRoom (server already emitted roomChanged separately)
        cb?.({
            success:true,
            data:{
                newRoom: target,
                fromRoom: data?.fromRoom || undefined,
                players: gameServer.getPlayersInRoom(target)
            }
        });
    });

    socket.on('chatMessage', ({ message }) => {
        if (!socket.data.authed || typeof message !== 'string') return;
        const clean = message.trim(); if (!clean) return;
        const p = gameServer.players.get(socket.id); if (!p) return;
        const room = gameServer.rooms.get(p.currentRoom);
        room.players.forEach(pl => io.to(pl.id).emit('chatMessage', { playerId: socket.id, message: clean }));
    });

    socket.on('disconnect', () => {
        if (socket.data.authed) gameServer.removePlayer(socket.id);
        console.log('[socket] disconnect', socket.id);
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] listening on http://localhost:${PORT}`);
}).on('error', (e) => {
    console.error('[server] listen error', e);

});
