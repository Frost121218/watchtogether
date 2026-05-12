const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static(path.join(__dirname, 'public')));

// Хранилище комнат
// videoSrc: string | null
// videoType: 'video' | 'youtube' | 'rutube' | null
const rooms = {};

function genCode() {
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}

io.on('connection', (socket) => {

  socket.on('create_room', ({ roomName, userName }, cb) => {
    const code = genCode();
    rooms[code] = {
      name: roomName || 'Моя комната',
      host: socket.id,
      users: new Map([[socket.id, userName || 'Гость']]),
      videoSrc: null,
      videoType: null,
      state: { playing: false, time: 0, updatedAt: Date.now() }
    };
    socket.join(code);
    socket.roomCode = code;
    socket.userName = userName || 'Гость';
    cb({ ok: true, code, roomName: rooms[code].name });
    io.to(code).emit('users_update', getUserList(code));
    io.to(code).emit('sys_msg', `${userName} создал комнату`);
  });

  socket.on('join_room', ({ code, userName }, cb) => {
    const room = rooms[code];
    if (!room) return cb({ ok: false, error: 'Комната не найдена' });
    room.users.set(socket.id, userName || 'Гость');
    socket.join(code);
    socket.roomCode = code;
    socket.userName = userName || 'Гость';
    cb({ ok: true, roomName: room.name, videoSrc: room.videoSrc, videoType: room.videoType, state: room.state });
    io.to(code).emit('users_update', getUserList(code));
    io.to(code).emit('sys_msg', `${userName} присоединился`);
    if (room.videoSrc) {
      const elapsed = room.state.playing ? (Date.now() - room.state.updatedAt) / 1000 : 0;
      socket.emit('sync_state', {
        videoSrc: room.videoSrc,
        videoType: room.videoType,
        playing: room.state.playing,
        time: room.state.time + elapsed
      });
    }
  });

  // Загрузить видео — теперь с типом
  socket.on('load_video', ({ src, videoType }) => {
    const code = socket.roomCode;
    if (!rooms[code]) return;
    rooms[code].videoSrc = src;
    rooms[code].videoType = videoType || 'video';
    rooms[code].state = { playing: false, time: 0, updatedAt: Date.now() };
    io.to(code).emit('video_loaded', { src, videoType: rooms[code].videoType });
    io.to(code).emit('sys_msg', `${socket.userName} загрузил видео`);
  });

  socket.on('play', ({ time }) => {
    const code = socket.roomCode;
    if (!rooms[code]) return;
    rooms[code].state = { playing: true, time: time || 0, updatedAt: Date.now() };
    socket.to(code).emit('remote_play', { time: time || 0 });
    io.to(code).emit('sys_msg', `${socket.userName} ▶ запустил`);
  });

  socket.on('pause', ({ time }) => {
    const code = socket.roomCode;
    if (!rooms[code]) return;
    rooms[code].state = { playing: false, time: time || 0, updatedAt: Date.now() };
    socket.to(code).emit('remote_pause', { time: time || 0 });
    io.to(code).emit('sys_msg', `${socket.userName} ⏸ пауза`);
  });

  socket.on('seek', ({ time }) => {
    const code = socket.roomCode;
    if (!rooms[code]) return;
    rooms[code].state.time = time;
    rooms[code].state.updatedAt = Date.now();
    socket.to(code).emit('remote_seek', { time });
    io.to(code).emit('sys_msg', `${socket.userName} перемотал → ${fmtTime(time)}`);
  });

  socket.on('chat_msg', ({ text }) => {
    const code = socket.roomCode;
    if (!rooms[code] || !text.trim()) return;
    io.to(code).emit('chat_msg', { user: socket.userName, text: text.trim() });
  });

  socket.on('disconnect', () => {
    const code = socket.roomCode;
    if (!code || !rooms[code]) return;
    const name = rooms[code].users.get(socket.id) || 'Кто-то';
    rooms[code].users.delete(socket.id);
    if (rooms[code].users.size === 0) {
      delete rooms[code];
    } else {
      io.to(code).emit('users_update', getUserList(code));
      io.to(code).emit('sys_msg', `${name} вышел`);
    }
  });
});

function getUserList(code) {
  if (!rooms[code]) return [];
  return Array.from(rooms[code].users.values());
}

function fmtTime(s) {
  if (isNaN(s)) return '0:00';
  const m = Math.floor(s / 60), sc = Math.floor(s % 60);
  return `${m}:${sc < 10 ? '0' : ''}${sc}`;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`WatchParty запущен на порту ${PORT}`));