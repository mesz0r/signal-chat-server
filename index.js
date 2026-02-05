/**
 * Signal Chat - Signaling Server
 * Для локального использования и деплоя на Render/Railway/etc
 */

const { Server } = require('socket.io');
const http = require('http');

const PORT = process.env.PORT || 3001;
const isDev = process.env.NODE_ENV !== 'production';

const httpServer = http.createServer((req, res) => {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  
  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }
  
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ 
      status: 'ok', 
      users: users.size,
      uptime: Math.floor(process.uptime())
    }));
    return;
  }
  
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <title>Signal Chat Server</title>
        <style>
          * { box-sizing: border-box; }
          body { 
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
            max-width: 600px; 
            margin: 50px auto;
            padding: 20px;
            background: linear-gradient(135deg, #17212b 0%, #0e1621 100%);
            color: #f5f5f5;
            min-height: 100vh;
          }
          h1 { color: #5eb5f7; margin-bottom: 8px; }
          .subtitle { color: #8b9ba6; margin-bottom: 24px; }
          .card { 
            padding: 20px;
            background: rgba(255,255,255,0.05);
            border-radius: 12px;
            margin: 16px 0;
            border: 1px solid rgba(255,255,255,0.1);
          }
          .status { display: flex; align-items: center; gap: 8px; }
          .dot { 
            width: 10px; height: 10px; 
            background: #4fae4e; 
            border-radius: 50%;
            box-shadow: 0 0 8px #4fae4e;
          }
          .stat { 
            display: flex; justify-content: space-between; 
            padding: 8px 0; 
            border-bottom: 1px solid rgba(255,255,255,0.1);
          }
          .stat:last-child { border: none; }
          .stat-value { color: #5eb5f7; font-weight: 500; }
          .users-list { margin-top: 16px; }
          .user { 
            display: flex; align-items: center; gap: 8px;
            padding: 10px 12px; 
            background: rgba(94, 181, 247, 0.1);
            margin: 6px 0; 
            border-radius: 8px;
            font-size: 14px;
          }
          .user-dot { width: 8px; height: 8px; background: #4fae4e; border-radius: 50%; }
          .empty { color: #6c7883; font-style: italic; }
          code { 
            background: rgba(0,0,0,0.3); 
            padding: 2px 6px; 
            border-radius: 4px;
            font-size: 13px;
          }
        </style>
      </head>
      <body>
        <h1>🔐 Signal Chat</h1>
        <p class="subtitle">Signaling Server</p>
        
        <div class="card">
          <div class="status">
            <div class="dot"></div>
            <span>Сервер работает</span>
          </div>
        </div>
        
        <div class="card">
          <div class="stat">
            <span>Пользователей онлайн</span>
            <span class="stat-value">${users.size}</span>
          </div>
          <div class="stat">
            <span>Uptime</span>
            <span class="stat-value">${formatUptime(process.uptime())}</span>
          </div>
          <div class="stat">
            <span>Окружение</span>
            <span class="stat-value">${isDev ? 'Development' : 'Production'}</span>
          </div>
        </div>
        
        <div class="card">
          <strong>Активные пользователи:</strong>
          <div class="users-list">
            ${users.size > 0 
              ? Array.from(users.entries()).map(([id, data]) => 
                  `<div class="user"><div class="user-dot"></div>${escapeHtml(data.username)}</div>`
                ).join('')
              : '<p class="empty">Пока никого нет</p>'
            }
          </div>
        </div>
      </body>
    </html>
  `);
});

function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}ч ${m}м`;
  if (m > 0) return `${m}м ${s}с`;
  return `${s}с`;
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

const io = new Server(httpServer, {
  cors: { 
    origin: '*', 
    methods: ['GET', 'POST'],
    credentials: true
  },
  transports: ['websocket', 'polling'],
  pingTimeout: 60000,
  pingInterval: 25000,
});

// Storage
const users = new Map();
const socketToUser = new Map();

function log(type, ...args) {
  const time = new Date().toISOString().slice(11, 19);
  console.log(`[${time}] [${type}]`, ...args);
}

io.on('connection', (socket) => {
  log('CONNECT', socket.id.slice(0, 8));
  
  socket.on('register', ({ id, username }) => {
    log('REGISTER', `${username} (${id.slice(0, 8)}...)`);
    
    // Удаляем старое подключение если есть
    const oldSocketId = users.get(id)?.socketId;
    if (oldSocketId && oldSocketId !== socket.id) {
      socketToUser.delete(oldSocketId);
    }
    
    users.set(id, {
      socketId: socket.id,
      username,
      lastSeen: Date.now()
    });
    socketToUser.set(socket.id, id);
    
    // Broadcast новый пользователь
    socket.broadcast.emit('peer-online', { peerId: id, username });
    
    // Отправляем список онлайн
    const onlineUsers = Array.from(users.entries())
      .filter(([uid]) => uid !== id)
      .map(([uid, data]) => ({ id: uid, username: data.username }));
    
    socket.emit('online-users', onlineUsers);
    log('ONLINE', `Total: ${users.size}`);
  });
  
  socket.on('signal', ({ to, signal }) => {
    const fromId = socketToUser.get(socket.id);
    const toPeer = users.get(to);
    
    if (toPeer) {
      io.to(toPeer.socketId).emit('signal', { from: fromId, signal });
    }
  });
  
  socket.on('message', ({ to, message }) => {
    const fromId = socketToUser.get(socket.id);
    const toPeer = users.get(to);
    
    if (toPeer) {
      log('RELAY', `${fromId?.slice(0,8)} → ${to.slice(0,8)}`);
      io.to(toPeer.socketId).emit('message', { from: fromId, message });
    } else {
      log('RELAY', `${to.slice(0,8)} offline`);
    }
  });
  
  socket.on('check-online', ({ peerId }, callback) => {
    if (typeof callback === 'function') {
      callback({ online: users.has(peerId) });
    }
  });
  
  socket.on('disconnect', () => {
    const userId = socketToUser.get(socket.id);
    if (userId) {
      const userData = users.get(userId);
      log('DISCONNECT', userData?.username || userId.slice(0, 8));
      socket.broadcast.emit('peer-offline', { peerId: userId });
      users.delete(userId);
      socketToUser.delete(socket.id);
    }
  });
});

// Start server
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('╔════════════════════════════════════════╗');
  console.log('║                                        ║');
  console.log('║   🔐 Signal Chat Signaling Server      ║');
  console.log('║                                        ║');
  console.log(`║   Port: ${PORT}                            ║`);
  console.log(`║   Mode: ${isDev ? 'Development' : 'Production '}                 ║`);
  console.log('║                                        ║');
  console.log('║   Ready for connections!               ║');
  console.log('║                                        ║');
  console.log('╚════════════════════════════════════════╝');
  console.log('');
});

process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
