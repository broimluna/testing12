export class Player {
    constructor(socketId, data = {}) {
        this.id = socketId;
        this.name = data.name || `Player${socketId.substring(0, 6)}`;
        this.x = data.x || 400;
        this.y = data.y || 300;
        this.currentRoom = null;
    }

    toJSON() {
        return { id: this.id, name: this.name, x: this.x, y: this.y };
    }
}