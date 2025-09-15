export class Room {
    constructor(name, io) {
        this.name = name;
        this.players = new Map();
        this.io = io;
    }

    addPlayer(player) {
        this.players.set(player.id, player);
    }

    removePlayer(socketId) {
        this.players.delete(socketId);
    }

    getPlayers() {
        return Array.from(this.players.values()).map(p => p.toJSON());
    }

    broadcast(event, data, excludeSocketId = null) {
        this.players.forEach(player => {
            if (player.id !== excludeSocketId) {
                this.io.to(player.id).emit(event, data);
            }
        });
    }
}