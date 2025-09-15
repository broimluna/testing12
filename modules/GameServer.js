import { Room } from './Room.js';
import { Player } from './Player.js';

export class GameServer {
    constructor(io) {
        this.io = io;
        this.players = new Map(); // id -> player
        this.rooms = new Map();   // roomName -> { name, players:Set<player>, broadcast() }
        this._initDefaultRooms();
    }

    _initDefaultRooms() {
        this.createRoom('town');
    }

    createRoom(name) {
        if (this.rooms.has(name)) return this.rooms.get(name);
        const room = {
            name,
            players: new Set(),
            broadcast: (event, payload, exceptId) => {
                room.players.forEach(p => {
                    if (p.id === exceptId) return;
                    this.io.to(p.id).emit(event, payload);
                });
            }
        };
        this.rooms.set(name, room);
        return room;
    }

    addPlayer(socketId) {
        const player = {
            id: socketId,
            name: 'Pending',
            x: 400,
            y: 300,
            currentRoom: 'town',
            toJSON: () => ({ id: player.id, name: player.name, x: player.x, y: player.y })
        };
        this.players.set(socketId, player);
        this.rooms.get('town').players.add(player);
        return player;
    }

    removePlayer(id) {
        const p = this.players.get(id);
        if (!p) return;
        const room = this.rooms.get(p.currentRoom);
        if (room) {
            room.players.delete(p);
            room.broadcast('playerLeft', { playerId: id }, id);
        }
        this.players.delete(id);
    }

    updatePlayerPosition(id, { x, y }) {
        const p = this.players.get(id);
        if (!p) return;
        p.x = x;
        p.y = y;
        const room = this.rooms.get(p.currentRoom);
        if (room) {
            room.broadcast('playerMoved', { playerId: id, x, y }, id);
        }
    }

    movePlayerToRoom(id, newRoom) {
        const p = this.players.get(id);
        if (!p) {
            console.warn('[GameServer] movePlayerToRoom: no player', id);
            return false;
        }
        if (!newRoom || typeof newRoom !== 'string') {
            console.warn('[GameServer] movePlayerToRoom: invalid newRoom', newRoom);
            return false;
        }
        // If same room, treat as success (no-op)
        if (p.currentRoom === newRoom) {
            return true;
        }
        // Auto-create room if missing (or remove this if you want strict whitelist)
        if (!this.rooms.has(newRoom)) {
            console.log('[GameServer] Auto-creating room', newRoom);
            this.createRoom(newRoom);
        }

        const oldRoom = this.rooms.get(p.currentRoom);
        if (oldRoom) {
            oldRoom.players.delete(p);
            oldRoom.broadcast('playerLeft', { playerId: id }, id);
        }

        p.currentRoom = newRoom;
        const room = this.rooms.get(newRoom);
        if (!room) {
            console.warn('[GameServer] movePlayerToRoom: room creation failed', newRoom);
            return false;
        }
        room.players.add(p);

        // Send new room snapshot to mover
        this.io.to(id).emit('roomChanged', {
            newRoom,
            players: this.getPlayersInRoom(newRoom)
        });

        // Notify others in that room
        room.broadcast('playerJoined', p.toJSON(), id);
        return true;
    }

    getPlayersInRoom(roomName) {
        const room = this.rooms.get(roomName);
        if (!room) return [];
        return [...room.players].map(p => p.toJSON());
    }
}