'use strict';

const http = require('http');
const os = require('os');
const path = require('path');
const { Server } = require('socket.io');

const Constants = require('./src/Server/Domain/Constants');
const RateLimiter = require('./src/Server/Domain/RateLimiter');
const RoomRepository = require('./src/Server/Repositories/RoomRepository');
const UserRepository = require('./src/Server/Repositories/UserRepository');
const GroupRepository = require('./src/Server/Repositories/GroupRepository');
const PushRepository = require('./src/Server/Repositories/PushRepository');
const MatchmakingService = require('./src/Server/Services/MatchmakingService');
const PushService = require('./src/Server/Services/PushService');
const TransferService = require('./src/Server/Services/TransferService');
const SocialService = require('./src/Server/Services/SocialService');
const RoomService = require('./src/Server/Services/RoomService');
const { CreateHttpApp } = require('./src/Server/Transport/HttpApp');
const SocketController = require('./src/Server/Transport/SocketController');

const PublicDir = path.join(__dirname, 'public');
const Port = process.env.PORT || Constants.DefaultPort;

const RoomRepo = new RoomRepository();
const UserRepo = new UserRepository();
const GroupRepo = new GroupRepository();
const PushRepo = new PushRepository();
const Matchmaking = new MatchmakingService();

let IoInstance = null;
const HttpServer = http.createServer((Req, Res) => {
  ExpressApp(Req, Res);
});

IoInstance = new Server(HttpServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingInterval: 3000,
  pingTimeout: 4000,
  maxHttpBufferSize: Constants.SocketMaxBufferSize,
  perMessageDeflate: false
});

const ExpressApp = CreateHttpApp(PublicDir, RoomRepo, UserRepo, IoInstance);

const Emitter = {
  Broadcast: (Event, Data) => IoInstance.emit(Event, Data),
  ToRoom: (RoomCode, Event, Data) => IoInstance.to(RoomCode).emit(Event, Data),
  ToSocket: (SocketId, Event, Data) => IoInstance.to(SocketId).emit(Event, Data),
  GetSocket: (SocketId) => IoInstance.sockets.sockets.get(SocketId),
  IsSocketConnected: (SocketId) => {
    const Sock = IoInstance.sockets.sockets.get(SocketId);
    return Boolean(Sock && Sock.connected);
  }
};

const Limiter = new RateLimiter();
const PushSvc = new PushService(PushRepo);
const TransferSvc = new TransferService();
const SocialSvc = new SocialService(UserRepo, Emitter, GroupRepo, RoomRepo, PushSvc);
const RoomSvc = new RoomService(RoomRepo, UserRepo, Matchmaking, SocialSvc, Emitter);
const Controller = new SocketController(IoInstance, RoomSvc, SocialSvc, Matchmaking, RoomRepo, UserRepo, Limiter, GroupRepo, PushSvc, TransferSvc);

Controller.Attach();

HttpServer.listen(Port, '0.0.0.0', () => {
  console.log(`Abalone server listening on http://localhost:${Port}`);
  const Interfaces = os.networkInterfaces();
  for (const Name of Object.keys(Interfaces)) {
    for (const Net of Interfaces[Name] || []) {
      if (Net.family === 'IPv4' && !Net.internal) {
        console.log(`LAN: http://${Net.address}:${Port}`);
      }
    }
  }
});
