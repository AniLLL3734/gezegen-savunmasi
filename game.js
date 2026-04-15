const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

canvas.width = window.innerWidth;
canvas.height = window.innerHeight;

// --- OYUN DURUMU VE DEĞİŞKENLER ---
let gameState = 'SPLASH'; // SPLASH, PLAYING, MARKET, GAMEOVER, PAUSED
let lastTime = 0;
let animationId;

let score = 0;
let gold = 0;
let wave = 1;

let enemies = [];
let bullets = [];
let enemyBullets = [];
let homingMissiles = [];
let particles = [];
let bots = [];
let supportBullets = [];
let floatingTexts = [];
let frigates = [];

const mouse = { x: canvas.width / 2, y: canvas.height / 2, down: false };
const keys = {};

// --- MERKEZ (ÇEKİRDEK) ---
const core = {
    x: canvas.width / 2,
    y: canvas.height / 2,
    radius: 40,
    hp: 200,    // Başlangıç çok zor olduğu için 100'den 200'e çıkarıldı.
    maxHp: 200,
    shield: 0,
    maxShield: 0,
    angle: 0,
    lastShot: 0,
    lastHomingShot: 0,

    // Yükseltme Seviyeleri
    upgrades: {
        shieldLvl: 0,
        goldMultLvl: 0,
        fireRateLvl: 0,
        multiShotLvl: 0,
        pierceLvl: 0, // Yeni
        homingLvl: 0, // Yeni
        slowAuraLvl: 0, // Yeni
        bot7000: 0,
        bot9000: 0
    },

    getFireDelay: function () {
        // Başlangıç atış hızı arttırıldı (Eski 400ms -> Yeni 250ms), Max hız 40ms taranmalı
        return Math.max(40, 250 - (this.upgrades.fireRateLvl * 14));
    },

    getGoldMultiplier: function () {
        return 1 + (this.upgrades.goldMultLvl * 0.2);
    }
};

// --- DALGA (WAVE) SİSTEMİ ---
let enemiesToSpawn = 0;
let enemiesSpawned = 0;
let waveActive = false;
let spawnTimer = 0;

// --- ULTİ SİSTEMİ ---
let ultiCharge = 0;
const MAX_ULTI = 100;
let ultiActive = false;
let ultiTimer = 0;

// --- EVENT LİSTENERS ---
window.addEventListener('resize', () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    core.x = canvas.width / 2;
    core.y = canvas.height / 2;
});

canvas.addEventListener('mousemove', e => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
});

canvas.addEventListener('mousedown', () => mouse.down = true);
canvas.addEventListener('mouseup', () => mouse.down = false);
canvas.addEventListener('touchstart', (e) => { mouse.down = true; mouse.x = e.touches[0].clientX; mouse.y = e.touches[0].clientY; });
canvas.addEventListener('touchend', () => mouse.down = false);
canvas.addEventListener('touchmove', (e) => { mouse.x = e.touches[0].clientX; mouse.y = e.touches[0].clientY; });

window.addEventListener('keydown', e => {
    keys[e.code] = true;
    if (e.code === 'Space' && gameState === 'PLAYING' && ultiCharge >= MAX_ULTI && !ultiActive) {
        triggerUlti();
    }
    if ((e.code === 'Escape' || e.code === 'KeyP')) {
        togglePause();
    }
});
window.addEventListener('keyup', e => keys[e.code] = false);

// Splash Screen Butonu
document.getElementById('start-btn').addEventListener('click', () => {
    document.getElementById('splash-screen').style.opacity = '0';
    setTimeout(() => {
        document.getElementById('splash-screen').classList.add('hidden');
        document.getElementById('ui-layer').classList.remove('hidden');
        startGame();
    }, 1000);
});

// Splash açılış animasyonu simülasyonu
setTimeout(() => {
    document.getElementById('start-btn').classList.remove('hidden');
    document.getElementById('start-btn').style.animation = 'flash 1s infinite alternate';
}, 2500);

// Market ve Restart butonları
document.getElementById('next-wave-btn').addEventListener('click', startNextWave);
document.getElementById('restart-btn').addEventListener('click', resetGame);
document.getElementById('resume-btn').addEventListener('click', togglePause);

function togglePause() {
    if (gameState === 'PLAYING') {
        gameState = 'PAUSED';
        document.getElementById('pause-screen').classList.remove('hidden');
    } else if (gameState === 'PAUSED') {
        gameState = 'PLAYING';
        document.getElementById('pause-screen').classList.add('hidden');
        lastTime = document.timeline ? document.timeline.currentTime : performance.now();
        requestAnimationFrame(gameLoop);
    }
}

// --- SINIFLAR (CLASSES) ---

class Bullet {
    constructor(x, y, angle, speed, damage, color, size, isPlayer = true, life = 150) {
        this.x = x;
        this.y = y;
        this.vx = Math.cos(angle) * speed;
        this.vy = Math.sin(angle) * speed;
        this.damage = damage;
        this.color = color;
        this.size = size;
        this.isPlayer = isPlayer;
        this.life = life;
        this.piercedEnemies = new Set(); // Delicilik için
    }
    update() {
        this.x += this.vx;
        this.y += this.vy;
        this.life--;
    }
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, this.life / 20);
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fillStyle = this.color;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.fill();
        ctx.closePath();
        ctx.restore();
    }
}

class HomingMissile {
    constructor(x, y, damage) {
        this.x = x;
        this.y = y;
        this.vx = 0;
        this.vy = 0;
        this.speed = 7;
        this.damage = damage;
        this.color = '#ffaa00';
        this.size = 6;
        this.target = null;
        this.life = 300;
    }
    update() {
        if (!this.target || this.target.hp <= 0 || !enemies.includes(this.target)) {
            let minDist = Infinity;
            this.target = null;
            for (let e of enemies) {
                let d = Math.hypot(e.x - this.x, e.y - this.y);
                if (d < minDist) {
                    minDist = d;
                    this.target = e;
                }
            }
        }

        if (this.target) {
            let dx = this.target.x - this.x;
            let dy = this.target.y - this.y;
            let angle = Math.atan2(dy, dx);
            let desiredVx = Math.cos(angle) * this.speed;
            let desiredVy = Math.sin(angle) * this.speed;
            this.vx += (desiredVx - this.vx) * 0.15; // Manevra kabiliyeti
            this.vy += (desiredVy - this.vy) * 0.15;
            this.x += this.vx;
            this.y += this.vy;
            let currentAngle = Math.atan2(this.vy, this.vx);
            this.angle = currentAngle;
        } else {
            this.x += this.vx;
            this.y += this.vy;
            this.angle = Math.atan2(this.vy, this.vx);
        }

        this.life--;
        if (Math.random() < 0.4) {
            particles.push(new Particle(this.x, this.y, '#ff0000', 2, 1, false));
        }
    }
    draw(ctx) {
        ctx.save();
        ctx.beginPath();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.angle || 0);
        ctx.moveTo(10, 0);
        ctx.lineTo(-5, 6);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-5, -6);
        ctx.closePath();
        ctx.fillStyle = this.color;
        ctx.shadowBlur = 15;
        ctx.shadowColor = this.color;
        ctx.fill();
        ctx.restore();
    }
}

class SupportBullet extends Bullet {
    constructor(x, y, angle) {
        super(x, y, angle, 12, 100, '#39ff14', 4, true, 200);
    }
}

// --- DÜŞMAN SINIFLARI (GELİŞMİŞ SÜRÜ VE TANK MODELLERİ) ---

class Enemy {
    constructor(x, y, waveIdx) {
        this.x = x;
        this.y = y;
        this.hpMultiplier = Math.pow(1.10, waveIdx - 1); // 1.15'den 1.10'a düşürüldü (daha makul zorluk)
        this.hp = 10;
        this.maxHp = 10;
        this.speed = 1;
        this.radius = 16;
        this.color = '#fff';
        this.goldValue = 10;
        this.slowEffect = 1.0;
    }
    update(timestamp) {
        let currentSpeed = this.speed * this.slowEffect;
        let dx = core.x - this.x;
        let dy = core.y - this.y;
        let dist = Math.hypot(dx, dy);
        if (dist > 0) {
            this.x += (dx / dist) * currentSpeed;
            this.y += (dy / dist) * currentSpeed;
        }
    }
    drawHpBar(ctx) {
        if (this.hp < this.maxHp) {
            ctx.fillStyle = 'red';
            ctx.fillRect(this.x - 10, this.y - this.radius - 10, 20, 3);
            ctx.fillStyle = '#39ff14';
            ctx.fillRect(this.x - 10, this.y - this.radius - 10, 20 * Math.max(0, this.hp / this.maxHp), 3);
        }
    }
}

// 1. Normal Hexagon Düşman
class NormalEnemy extends Enemy {
    constructor(x, y, waveIdx) {
        super(x, y, waveIdx);
        this.maxHp = 15 * this.hpMultiplier;
        this.hp = this.maxHp;
        this.speed = 1.0 + Math.random() * 0.4;
        this.radius = 16;
        this.color = '#ff8800';
        this.goldValue = 10;
    }
    draw(ctx) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            ctx.lineTo(this.x + this.radius * Math.cos(i * Math.PI / 3), this.y + this.radius * Math.sin(i * Math.PI / 3));
        }
        ctx.closePath();
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 2;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.stroke();
        this.drawHpBar(ctx);
        ctx.restore();
    }
}

// 2. Hızlı Akıncı Düşman (Üçgen)
class FastEnemy extends Enemy {
    constructor(x, y, waveIdx) {
        super(x, y, waveIdx);
        this.maxHp = 8 * this.hpMultiplier;
        this.hp = this.maxHp;
        this.speed = 2.0 + Math.random() * 0.8;
        this.radius = 12;
        this.color = '#ff00ea';
        this.goldValue = 15;
    }
    draw(ctx) {
        ctx.save();
        ctx.beginPath();
        let angle = Math.atan2(core.y - this.y, core.x - this.x);
        ctx.translate(this.x, this.y);
        ctx.rotate(angle);
        ctx.moveTo(this.radius, 0);
        ctx.lineTo(-this.radius, this.radius * 0.8);
        ctx.lineTo(-this.radius, -this.radius * 0.8);
        ctx.closePath();
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 2;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.stroke();

        ctx.rotate(-angle);
        ctx.translate(-this.x, -this.y);
        this.drawHpBar(ctx);
        ctx.restore();
    }
}

// 3. Tank Düşman (Kare)
class TankEnemy extends Enemy {
    constructor(x, y, waveIdx) {
        super(x, y, waveIdx);
        this.maxHp = 50 * this.hpMultiplier;
        this.hp = this.maxHp;
        this.speed = 0.5 + Math.random() * 0.2;
        this.radius = 25;
        this.color = '#ff3333';
        this.goldValue = 40;
    }
    draw(ctx) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(this.x - this.radius, this.y - this.radius, this.radius * 2, this.radius * 2);
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 3;
        ctx.shadowBlur = 15;
        ctx.shadowColor = this.color;
        ctx.stroke();
        this.drawHpBar(ctx);
        ctx.restore();
    }
}

// 4. Uzaktan Ateş Eden Menzilli Düşman (Elmas)
class ShooterEnemy extends Enemy {
    constructor(x, y, waveIdx) {
        super(x, y, waveIdx);
        this.maxHp = 12 * this.hpMultiplier;
        this.hp = this.maxHp;
        this.speed = 0.8 + Math.random() * 0.3;
        this.radius = 18;
        this.color = '#ffff00'; // Sarı
        this.goldValue = 25;
        this.lastShot = 0;
        this.stopDist = 250 + Math.random() * 100; // Çekirdeğe çok yaklaşmaz
    }
    update(timestamp) {
        let currentSpeed = this.speed * this.slowEffect;
        let dx = core.x - this.x;
        let dy = core.y - this.y;
        let dist = Math.hypot(dx, dy);

        if (dist > this.stopDist) {
            this.x += (dx / dist) * currentSpeed;
            this.y += (dy / dist) * currentSpeed;
        }

        // Ateş etme mantığı
        if (dist < this.stopDist + 50 && timestamp - this.lastShot > 2500) {
            let angle = Math.atan2(dy, dx);
            enemyBullets.push(new Bullet(this.x, this.y, angle, 4, 15, '#ffff00', 4, false));
            this.lastShot = timestamp + Math.random() * 1000;
        }
    }
    draw(ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.beginPath();
        ctx.moveTo(this.radius, 0);
        ctx.lineTo(0, this.radius);
        ctx.lineTo(-this.radius, 0);
        ctx.lineTo(0, -this.radius);
        ctx.closePath();
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 2;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.stroke();

        ctx.translate(-this.x, -this.y);
        this.drawHpBar(ctx);
        ctx.restore();
    }
}

// 5. Işınlanan Düşman (Teleporter - Daire/Göz)
class TeleporterEnemy extends Enemy {
    constructor(x, y, waveIdx) {
        super(x, y, waveIdx);
        this.maxHp = 10 * this.hpMultiplier;
        this.hp = this.maxHp;
        this.speed = 0.6 + Math.random() * 0.4;
        this.radius = 14;
        this.color = '#00ffff'; // Gök Mavisi
        this.goldValue = 30;
        this.lastTeleport = 0;
    }
    update(timestamp) {
        super.update(timestamp);
        // Rastgele Işınlanma
        if (timestamp - this.lastTeleport > 3000 && Math.random() < 0.02) {
            let angle = Math.random() * Math.PI * 2;
            let dist = 100 + Math.random() * 100; // Merkeze doğru veya etrafta
            createMuzzleFlash(this.x, this.y, this.color); // Eski yerinde partikül
            this.x += Math.cos(angle) * dist;
            this.y += Math.sin(angle) * dist;
            createMuzzleFlash(this.x, this.y, this.color); // Yeni yerinde partikül
            this.lastTeleport = timestamp;
        }
    }
    draw(ctx) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 2;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.stroke();
        // İçine küçük göz
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius / 2, 0, Math.PI * 2);
        ctx.fillStyle = this.color;
        ctx.fill();

        this.drawHpBar(ctx);
        ctx.restore();
    }
}

// 6. Şifacı Düşman (Healer - Artı sembolü)
class HealerEnemy extends Enemy {
    constructor(x, y, waveIdx) {
        super(x, y, waveIdx);
        this.maxHp = 25 * this.hpMultiplier;
        this.hp = this.maxHp;
        this.speed = 0.8;
        this.radius = 18;
        this.color = '#00ff00'; // Yeşil
        this.goldValue = 25;
        this.lastHeal = 0;
    }
    update(timestamp) {
        super.update(timestamp);
        // Yakındaki Düşmanlara Can Verme (Aura)
        if (timestamp - this.lastHeal > 2000) {
            let healed = false;
            for (let e of enemies) {
                if (e !== this && Math.hypot(this.x - e.x, this.y - e.y) < 200) {
                    if (e.hp < e.maxHp) {
                        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.2); // %20 Heal
                        createMuzzleFlash(e.x, e.y, '#00ff00');
                        healed = true;
                    }
                }
            }
            if (healed) {
                // Healer pulse efektiv render logic in drawGame or handled by particles, omitting ctx here to avoid sync issues.
            }
            this.lastHeal = timestamp;
        }
    }
    draw(ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.beginPath();
        ctx.rect(-12, -4, 24, 8);
        ctx.rect(-4, -12, 8, 24);
        ctx.fillStyle = 'rgba(0, 255, 0, 0.2)';
        ctx.fill();
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 2;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.stroke();
        ctx.translate(-this.x, -this.y);
        this.drawHpBar(ctx);
        ctx.restore();
    }
}

// 7. Kamikaze Düşman (Orak / Keskin üçgen, patlayıcı)
class KamikazeEnemy extends Enemy {
    constructor(x, y, waveIdx) {
        super(x, y, waveIdx);
        this.maxHp = 40 * this.hpMultiplier;
        this.hp = this.maxHp;
        this.speed = 4.0 + Math.random() * 1.5; // Çok Hızlı
        this.radius = 14;
        this.color = '#ffaa00'; // Turuncu / Paslı
        this.goldValue = 20;
        this.isKamikaze = true;
    }
    draw(ctx) {
        ctx.save();
        ctx.beginPath();
        let angle = Math.atan2(core.y - this.y, core.x - this.x);
        ctx.translate(this.x, this.y);
        ctx.rotate(angle);
        ctx.moveTo(this.radius, 0);
        ctx.lineTo(-this.radius, this.radius);
        ctx.lineTo(-this.radius * 0.5, 0);
        ctx.lineTo(-this.radius, -this.radius);
        ctx.closePath();
        ctx.strokeStyle = this.color;
        ctx.fillStyle = 'rgba(255, 100, 0, 0.4)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;
        ctx.stroke();

        ctx.rotate(-angle);
        ctx.translate(-this.x, -this.y);
        this.drawHpBar(ctx);
        ctx.restore();
    }
}

// 8. Ana Gemi / Boss (Çok dayanıklı ve yavru üretir)
class BossEnemy extends Enemy {
    constructor(x, y, waveIdx) {
        super(x, y, waveIdx);
        this.maxHp = 400 * this.hpMultiplier; // Mini-boss stili
        this.hp = this.maxHp;
        this.speed = 0.3; // Çok Yavaş
        this.radius = 40;
        this.color = '#ff0055';
        this.goldValue = 250;
        this.lastSpawn = 0;
    }
    update(timestamp) {
        super.update(timestamp);
        // Yavru Doğa (Normal Enemy)
        if (timestamp - this.lastSpawn > 3500) {
            enemies.push(new FastEnemy(this.x + (Math.random() - 0.5) * 50, this.y + (Math.random() - 0.5) * 50, wave));
            createMuzzleFlash(this.x, this.y, '#ff00ea');
            this.lastSpawn = timestamp;
        }
    }
    draw(ctx) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            ctx.lineTo(this.x + this.radius * Math.cos(i * Math.PI / 4), this.y + this.radius * Math.sin(i * Math.PI / 4));
        }
        ctx.closePath();
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 4;
        ctx.shadowBlur = 20;
        ctx.shadowColor = this.color;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius / 2, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 0, 85, 0.5)';
        ctx.fill();

        this.drawHpBar(ctx);
        ctx.restore();
    }
}

class Particle {
    constructor(x, y, color, size, speed, isExplosion = true) {
        this.x = x;
        this.y = y;
        this.color = color;
        this.size = size;
        const angle = Math.random() * Math.PI * 2;
        this.vx = Math.cos(angle) * speed * (isExplosion ? Math.random() : 1);
        this.vy = Math.sin(angle) * speed * (isExplosion ? Math.random() : 1);
        this.life = 1.0;
        this.decay = Math.random() * 0.05 + 0.02;
    }
    update() {
        this.x += this.vx;
        this.y += this.vy;
        this.life -= this.decay;
        this.size *= 0.95; // Shrink
    }
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, this.life);
        ctx.fillStyle = this.color;
        ctx.shadowBlur = 5;
        ctx.shadowColor = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

class Bot {
    constructor(type, index, total) {
        this.type = type; // 7000 (Normal), 9000 (İmparator)
        this.angle = (Math.PI * 2 / total) * index;
        this.orbitRadius = type === 7000 ? 100 : 160;
        this.orbitSpeed = type === 7000 ? 0.02 : 0.015;
        this.x = core.x + Math.cos(this.angle) * this.orbitRadius;
        this.y = core.y + Math.sin(this.angle) * this.orbitRadius;
        this.lastShot = 0;
        this.color = type === 7000 ? '#00f3ff' : '#ff00ea';
        this.size = type === 7000 ? 8 : 14;
        this.hp = type === 7000 ? 200 : 800; // HP artırıldı
        this.maxHp = this.hp;
        this.aimAngle = 0;
    }
    update(timestamp) {
        // Orbit
        this.angle += this.orbitSpeed;
        this.x = core.x + Math.cos(this.angle) * this.orbitRadius;
        this.y = core.y + Math.sin(this.angle) * this.orbitRadius;

        // Auto Aim & Shoot
        let nearestDist = Infinity;
        let nearestEnemy = null;
        for (let e of enemies) {
            let dist = Math.hypot(this.x - e.x, this.y - e.y);
            if (dist < nearestDist) {
                nearestDist = dist;
                nearestEnemy = e;
            }
        }

        if (nearestEnemy && nearestDist < 400) {
            this.aimAngle = Math.atan2(nearestEnemy.y - this.y, nearestEnemy.x - this.x);
            let fireDelay = this.type === 7000 ? 800 : 300;
            if (timestamp - this.lastShot > fireDelay) {
                // Shoot
                let dmg = this.type === 7000 ? 10 : 30;
                let bSize = this.type === 7000 ? 3 : 6;
                let bColor = this.type === 7000 ? '#00f3ff' : '#ff00ea';
                bullets.push(new Bullet(this.x, this.y, this.aimAngle, 8, dmg, bColor, bSize, true, 100));
                this.lastShot = timestamp;
            }
        } else {
            this.aimAngle = this.angle + Math.PI / 2;
        }
    }
    draw(ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.aimAngle);

        ctx.fillStyle = this.color;
        ctx.shadowBlur = 10;
        ctx.shadowColor = this.color;

        ctx.beginPath();
        if (this.type === 7000) {
            ctx.moveTo(10, 0);
            ctx.lineTo(-5, 5);
            ctx.lineTo(-5, -5);
        } else {
            ctx.moveTo(15, 0);
            ctx.lineTo(0, 10);
            ctx.lineTo(-10, 0);
            ctx.lineTo(0, -10);
        }
        ctx.fill();
        ctx.closePath();

        ctx.restore();

        if (this.hp < this.maxHp) {
            ctx.fillStyle = 'red';
            ctx.fillRect(this.x - 10, this.y - 20, 20, 3);
            ctx.fillStyle = this.color;
            ctx.fillRect(this.x - 10, this.y - 20, 20 * (this.hp / this.maxHp), 3);
        }
    }
}

class UltiFrigate {
    constructor(side) {
        this.side = side;
        this.x = side === 'left' ? -100 : canvas.width + 100;
        this.y = -200;
        this.vy = 2;
        this.color = '#39ff14';
    }
    update(timestamp) {
        if (this.side === 'left' && this.x < 100) this.x += 10;
        if (this.side === 'right' && this.x > canvas.width - 100) this.x -= 10;

        this.y += this.vy;
        if (this.y > canvas.height + 200) this.y = -200;

        if (Math.random() < 0.2) {
            let angle = this.side === 'left' ? (Math.random() * Math.PI / 2 - Math.PI / 4) : (Math.PI + Math.random() * Math.PI / 2 - Math.PI / 4);
            supportBullets.push(new SupportBullet(this.x, this.y, angle));
            createMuzzleFlash(this.x, this.y, this.color);
        }
    }
    draw(ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);
        if (this.side === 'right') ctx.scale(-1, 1);

        ctx.fillStyle = '#111';
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 2;
        ctx.shadowBlur = 15;
        ctx.shadowColor = this.color;

        ctx.beginPath();
        ctx.moveTo(0, -80);
        ctx.lineTo(40, -40);
        ctx.lineTo(40, 40);
        ctx.lineTo(0, 80);
        ctx.lineTo(-20, 40);
        ctx.lineTo(-20, -40);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#00f3ff';
        ctx.beginPath();
        ctx.arc(-20, -20, 10, 0, Math.PI * 2);
        ctx.arc(-20, 20, 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    }
}

class FloatingText {
    constructor(x, y, text, color, isScore = false) {
        this.x = x + (Math.random() - 0.5) * 20;
        this.y = y + (Math.random() - 0.5) * 20;
        this.text = text;
        this.color = color;
        this.life = 1.0;
        this.vy = -1;
        this.isScore = isScore;
    }
    update() {
        this.y += this.vy;
        this.life -= 0.02;
    }
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, this.life);
        ctx.fillStyle = this.color;
        ctx.font = this.isScore ? "bold 20px 'Orbitron'" : "14px 'Orbitron'";
        ctx.shadowBlur = 5;
        ctx.shadowColor = this.color;
        ctx.fillText(this.text, this.x, this.y);
        ctx.restore();
    }
}

// --- EKRAN SARSINTISI (SCREEN SHAKE) ---
let shakeTime = 0;
let shakeIntensity = 0;
function applyScreenShake(ctx) {
    if (shakeTime > 0) {
        const dx = (Math.random() - 0.5) * shakeIntensity;
        const dy = (Math.random() - 0.5) * shakeIntensity;
        ctx.translate(dx, dy);
        shakeTime--;
        shakeIntensity *= 0.9;
    }
}

// --- PARTİKÜL / EFEKT FONKSİYONLARI ---
function createExplosion(x, y, color, count) {
    for (let i = 0; i < count; i++) {
        particles.push(new Particle(x, y, color, Math.random() * 4 + 2, Math.random() * 5 + 2));
    }
}

function createMuzzleFlash(x, y, color) {
    for (let i = 0; i < 5; i++) {
        particles.push(new Particle(x, y, color, Math.random() * 3, Math.random() * 2, false));
    }
}

// Çekirdeğe Toplu Hasar Verme Ve Bitiş Fonksiyonu
function dealDamageToCore(amount) {
    let dmgToDeal = amount;

    if (core.shield > 0) {
        if (core.shield >= dmgToDeal) {
            core.shield -= dmgToDeal;
            dmgToDeal = 0;
        } else {
            dmgToDeal -= core.shield;
            core.shield = 0;
        }
    }

    if (dmgToDeal > 0) {
        core.hp -= dmgToDeal;
    }

    shakeTime = 5;
    shakeIntensity = 10;

    updateUI(); // Anında arayüzde görünsün

    if (core.hp <= 0 && gameState !== 'GAMEOVER') {
        gameOver();
    }
}

// --- OYUN GÜNCELLEMELERİ VE ÇİZİM ---

function updateUI() {
    document.getElementById('hp-text').innerText = `${Math.floor(core.hp)}/${core.maxHp}`;
    document.getElementById('hp-bar').style.width = `${Math.max(0, (core.hp / core.maxHp) * 100)}%`;

    if (core.maxShield > 0) {
        document.getElementById('shield-container').classList.remove('hidden');
        document.getElementById('shield-text').innerText = `${Math.floor(core.shield)}/${core.maxShield}`;
        document.getElementById('shield-bar').style.width = `${Math.max(0, (core.shield / core.maxShield) * 100)}%`;
    }

    document.getElementById('wave-val').innerText = wave;
    document.getElementById('gold-val').innerText = Math.floor(gold);
    document.getElementById('score-val').innerText = score;

    // Ulti UI
    let clampedUlti = Math.min(ultiCharge, MAX_ULTI);
    document.getElementById('ulti-bar').style.width = `${(clampedUlti / MAX_ULTI) * 100}%`;
    if (clampedUlti >= MAX_ULTI && !ultiActive) {
        document.getElementById('ulti-ready-text').classList.remove('hidden');
    } else {
        document.getElementById('ulti-ready-text').classList.add('hidden');
    }
}

function triggerUlti() {
    ultiActive = true;
    ultiCharge = 0;
    ultiTimer = 8000; // 8 Seconds
    frigates = [new UltiFrigate('left'), new UltiFrigate('right')];
    document.getElementById('ui-layer').classList.add('glitch-active');

    let ui = document.getElementById('ui-layer');
    ui.style.animation = 'glitch 0.3s 2 alternate';
    setTimeout(() => ui.style.animation = '', 600);
}

function spawnSquad() {
    let angle = Math.random() * Math.PI * 2;
    let dist = Math.max(canvas.width, canvas.height) / 2 + 100;
    let cx = core.x + Math.cos(angle) * dist;
    let cy = core.y + Math.sin(angle) * dist;

    // Taktiksel Sürü Seçimi
    let rand = Math.random();
    let squadType = 'basic';

    if (wave >= 20 && Math.random() < 0.1) {
        squadType = 'bossFight';
    } else if (wave > 15) {
        if (rand < 0.2) squadType = 'assault';
        else if (rand < 0.4) squadType = 'tankCover';
        else if (rand < 0.55) squadType = 'shooters';
        else if (rand < 0.7) squadType = 'teleporters';
        else if (rand < 0.8) squadType = 'healerGroup';
        else squadType = 'kamikazeStrike';
    } else if (wave > 10) {
        if (rand < 0.15) squadType = 'assault';
        else if (rand < 0.35) squadType = 'tankCover';
        else if (rand < 0.55) squadType = 'shooters';
        else if (rand < 0.75) squadType = 'kamikazeStrike';
        else squadType = 'swarm';
    } else if (wave > 5) {
        if (rand < 0.15) squadType = 'tankCover';
        else if (rand < 0.35) squadType = 'shooters';
        else if (rand < 0.5) squadType = 'teleporters';
        else if (rand < 0.7) squadType = 'swarm';
        else squadType = 'basic';
    } else if (wave > 2) {
        if (rand < 0.4) squadType = 'swarm';
        else if (rand < 0.7) squadType = 'shooters';
        else squadType = 'basic';
    }

    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    const pX = -Math.sin(angle);
    const pY = Math.cos(angle);
    const spacing = 40;

    if (squadType === 'basic') {
        enemies.push(new NormalEnemy(cx, cy, wave));
        enemiesSpawned += 1;
    } else if (squadType === 'swarm') {
        for (let i = -1; i <= 1; i++) {
            let nx = cx + pX * (spacing * i);
            let ny = cy + pY * (spacing * i);
            enemies.push(new FastEnemy(nx, ny, wave));
        }
        enemiesSpawned += 3;
    } else if (squadType === 'tankCover') {
        enemies.push(new TankEnemy(cx, cy, wave));
        let subType = wave > 4 ? ShooterEnemy : NormalEnemy;
        enemies.push(new subType(cx + dirX * 60 + pX * 40, cy + dirY * 60 + pY * 40, wave));
        enemies.push(new subType(cx + dirX * 60 - pX * 40, cy + dirY * 60 - pY * 40, wave));
        enemiesSpawned += 3;
    } else if (squadType === 'shooters') {
        enemies.push(new ShooterEnemy(cx + pX * 30, cy + pY * 30, wave));
        enemies.push(new ShooterEnemy(cx - pX * 30, cy - pY * 30, wave));
        enemiesSpawned += 2;
    } else if (squadType === 'assault') {
        enemies.push(new TankEnemy(cx, cy, wave));
        enemies.push(new FastEnemy(cx + pX * 60 - dirX * 20, cy + pY * 60 - dirY * 20, wave));
        enemies.push(new FastEnemy(cx - pX * 60 - dirX * 20, cy - pY * 60 - dirY * 20, wave));
        enemies.push(new ShooterEnemy(cx + pX * 40 + dirX * 60, cy + pY * 40 + dirY * 60, wave));
        enemies.push(new ShooterEnemy(cx - pX * 40 + dirX * 60, cy - pY * 40 + dirY * 60, wave));
        enemiesSpawned += 5;
    } else if (squadType === 'teleporters') { // Yeni
        enemies.push(new TeleporterEnemy(cx + pX * 30, cy + pY * 30, wave));
        enemies.push(new TeleporterEnemy(cx - pX * 30, cy - pY * 30, wave));
        enemiesSpawned += 2;
    } else if (squadType === 'healerGroup') { // Yeni
        enemies.push(new HealerEnemy(cx, cy, wave));
        enemies.push(new TankEnemy(cx + dirX * 50, cy + dirY * 50, wave)); // Tankı öne koy
        enemiesSpawned += 2;
    } else if (squadType === 'kamikazeStrike') { // Yeni
        for (let i = -2; i <= 2; i++) {
            let nx = cx + pX * (30 * i);
            let ny = cy + pY * (30 * i);
            enemies.push(new KamikazeEnemy(nx, ny, wave));
        }
        enemiesSpawned += 5;
    } else if (squadType === 'bossFight') { // Yeni
        enemies.push(new BossEnemy(cx, cy, wave));
        enemiesSpawned += 5; // Boss çok yer kaplar
    }
}

function processWave(timestamp) {
    if (ultiActive) {
        ultiTimer -= (timestamp - lastTime);
        if (ultiTimer <= 0) {
            ultiActive = false;
            frigates = [];
            const comms = document.getElementById('comms-ui');
            comms.classList.remove('hidden');
            setTimeout(() => { comms.classList.add('hidden'); }, 4000);
        }
    }

    if (!waveActive) return;

    if (enemiesSpawned < enemiesToSpawn && timestamp - spawnTimer > Math.max(800, 2500 - wave * 80)) {
        spawnSquad();
        spawnTimer = timestamp;
    }

    if (enemiesSpawned >= enemiesToSpawn && enemies.length === 0) {
        waveActive = false;
        const waveS = document.getElementById('wave-announcement');
        waveS.classList.remove('hidden');
        waveS.style.animation = 'none';
        void waveS.offsetWidth;
        waveS.style.animation = 'glideIn 2.5s ease-out forwards';

        // Bonus Altın (Zorluk ödülü)
        gold += Math.floor(wave * 20);

        setTimeout(() => {
            waveS.classList.add('hidden');
            openMarket();
        }, 3000);
    }
}

function updateEntities(timestamp) {
    // Ateş Etme (Merkez)
    if (mouse.down && timestamp - core.lastShot > core.getFireDelay() && gameState === 'PLAYING') {
        const dx = mouse.x - core.x;
        const dy = mouse.y - core.y;
        core.angle = Math.atan2(dy, dx);

        let mCount = 1 + core.upgrades.multiShotLvl;
        let spread = 0.15;
        let startAngle = core.angle - (spread * (mCount - 1)) / 2;

        for (let i = 0; i < mCount; i++) {
            let a = startAngle + i * spread;
            let bx = core.x + Math.cos(a) * (core.radius + 10);
            let by = core.y + Math.sin(a) * (core.radius + 10);
            bullets.push(new Bullet(bx, by, a, 15, 10, '#00f3ff', 5));
        }
        createMuzzleFlash(core.x + Math.cos(core.angle) * core.radius, core.y + Math.sin(core.angle) * core.radius, '#00f3ff');
        core.lastShot = timestamp;
        shakeTime = 3;
        shakeIntensity = 5;
    } else if (gameState === 'PLAYING') {
        const dx = mouse.x - core.x;
        const dy = mouse.y - core.y;
        core.angle = Math.atan2(dy, dx);
    }

    // Güdümlü Füze Fırlatma (Otomatik)
    if (core.upgrades.homingLvl > 0 && timestamp - core.lastHomingShot > (2500 - core.upgrades.homingLvl * 300) && enemies.length > 0) {
        homingMissiles.push(new HomingMissile(core.x, core.y, 30 + core.upgrades.homingLvl * 15));
        core.lastHomingShot = timestamp;
    }

    // Mermiler
    for (let i = bullets.length - 1; i >= 0; i--) {
        let b = bullets[i];
        b.update();
        if (b.life <= 0 || b.x < 0 || b.x > canvas.width || b.y < 0 || b.y > canvas.height) {
            bullets.splice(i, 1);
        }
    }
    for (let i = enemyBullets.length - 1; i >= 0; i--) {
        let b = enemyBullets[i];
        b.update();

        let distToCore = Math.hypot(core.x - b.x, core.y - b.y);
        if (distToCore < core.radius + b.size) {
            dealDamageToCore(b.damage);
            createExplosion(b.x, b.y, b.color, 5);
            enemyBullets.splice(i, 1);
            continue;
        }

        if (b.life <= 0 || b.x < 0 || b.x > canvas.width || b.y < 0 || b.y > canvas.height) {
            enemyBullets.splice(i, 1);
        }
    }
    for (let i = supportBullets.length - 1; i >= 0; i--) {
        let sb = supportBullets[i];
        sb.update();
        if (sb.life <= 0) supportBullets.splice(i, 1);
    }
    for (let i = homingMissiles.length - 1; i >= 0; i--) {
        let hm = homingMissiles[i];
        hm.update();
        if (hm.life <= 0) homingMissiles.splice(i, 1);
    }

    for (let b of bots) b.update(timestamp);
    for (let f of frigates) f.update(timestamp);

    for (let i = particles.length - 1; i >= 0; i--) {
        particles[i].update();
        if (particles[i].life <= 0 || particles[i].size < 0.1) particles.splice(i, 1);
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
        floatingTexts[i].update();
        if (floatingTexts[i].life <= 0) floatingTexts.splice(i, 1);
    }

    // Yavaşlatma Aurası Hesabı
    let auraRadius = 0;
    let auraPower = 0;
    if (core.upgrades.slowAuraLvl > 0) {
        auraRadius = 150 + core.upgrades.slowAuraLvl * 30;
        auraPower = 0.1 + core.upgrades.slowAuraLvl * 0.1; // Max seviyede %60'a varan yavaşlatma
    }

    // Düşman Çarpışma ve Güncelleme
    for (let i = enemies.length - 1; i >= 0; i--) {
        let e = enemies[i];

        // Aura etkisi
        e.slowEffect = 1.0;
        if (auraRadius > 0) {
            let distToCenter = Math.hypot(core.x - e.x, core.y - e.y);
            if (distToCenter <= auraRadius) {
                e.slowEffect = Math.max(0.2, 1.0 - auraPower);
            }
        }

        e.update(timestamp);

        // Çekirdeğe Çarpmak
        let distToCore = Math.hypot(core.x - e.x, core.y - e.y);
        if (distToCore < core.radius + e.radius) {
            dealDamageToCore(e.maxHp * 0.3); // Hasar başlangıç için bir miktar dengelendi
            createExplosion(e.x, e.y, '#ff0000', 30);
            enemies.splice(i, 1);
            continue;
        }

        // Mermi Çarpışması (Bizim Mermiler)
        for (let j = bullets.length - 1; j >= 0; j--) {
            let b = bullets[j];
            if (Math.hypot(b.x - e.x, b.y - e.y) < e.radius + b.size && !b.piercedEnemies.has(e)) {
                e.hp -= b.damage;
                createExplosion(b.x, b.y, b.color, 5);
                b.piercedEnemies.add(e);
                if (b.piercedEnemies.size > core.upgrades.pierceLvl) {
                    bullets.splice(j, 1);
                }
            }
        }
        for (let j = supportBullets.length - 1; j >= 0; j--) {
            let b = supportBullets[j];
            if (Math.hypot(b.x - e.x, b.y - e.y) < e.radius + b.size) {
                e.hp -= b.damage;
                createExplosion(b.x, b.y, b.color, 5);
                supportBullets.splice(j, 1);
            }
        }
        for (let j = homingMissiles.length - 1; j >= 0; j--) {
            let hm = homingMissiles[j];
            if (Math.hypot(hm.x - e.x, hm.y - e.y) < e.radius + hm.size) {
                e.hp -= hm.damage;
                createExplosion(hm.x, hm.y, hm.color, 15);
                homingMissiles.splice(j, 1);
            }
        }

        // Botlarla Çarpışma
        for (let j = bots.length - 1; j >= 0; j--) {
            let b = bots[j];
            if (Math.hypot(b.x - e.x, b.y - e.y) < e.radius + b.size) {
                e.hp -= b.type === 7000 ? 50 : 200;
                b.hp -= e.maxHp;
                createExplosion(e.x, e.y, '#ffaa00', 10);
                if (b.hp <= 0) {
                    createExplosion(b.x, b.y, b.color, 30);
                    bots.splice(j, 1);
                }
            }
        }

        if (e.hp <= 0) {
            createExplosion(e.x, e.y, e.color, 20);
            let goldEarned = Math.floor(e.goldValue * core.getGoldMultiplier());
            gold += goldEarned;
            score += Math.floor(e.maxHp);
            ultiCharge += 2;

            floatingTexts.push(new FloatingText(e.x, e.y, `+${goldEarned}`, '#ffd700', true));
            floatingTexts.push(new FloatingText(e.x, e.y - 15, `${score} pts`, '#fff', false));

            enemies.splice(i, 1);
        }
    }
}

function drawGame(ctx) {
    ctx.fillStyle = 'rgba(5, 5, 16, 0.4)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    applyScreenShake(ctx);

    // Kalkan Çizimi
    if (core.maxShield > 0 && core.shield > 0) {
        ctx.beginPath();
        ctx.arc(core.x, core.y, core.radius + 15, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(0, 243, 255, ${0.2 + (core.shield / core.maxShield) * 0.5})`;
        ctx.lineWidth = 4;
        if (core.shield < core.maxShield * 0.5) ctx.setLineDash([10, 15]);
        ctx.shadowBlur = 15;
        ctx.shadowColor = '#00f3ff';
        ctx.stroke();
        ctx.closePath();
        ctx.setLineDash([]);
    }

    // Yavaşlatma Aurası Çizimi
    if (core.upgrades.slowAuraLvl > 0) {
        let auraRadius = 150 + core.upgrades.slowAuraLvl * 30;
        ctx.beginPath();
        ctx.arc(core.x, core.y, auraRadius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(138, 43, 226, 0.05)`;
        ctx.fill();
        ctx.strokeStyle = `rgba(138, 43, 226, 0.3)`;
        ctx.setLineDash([5, 10]);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.closePath();
    }

    // Merkez Çekirdek
    ctx.translate(core.x, core.y);
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(0, 0, core.radius, 0, Math.PI * 2);
    ctx.fill();

    const hpRatio = core.hp / core.maxHp;
    ctx.shadowBlur = 20;
    ctx.shadowColor = hpRatio > 0.5 ? '#00f3ff' : '#ff0000';
    ctx.strokeStyle = hpRatio > 0.5 ? '#00f3ff' : '#ff0000';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.rotate(core.angle);
    ctx.fillStyle = '#fff';
    ctx.shadowBlur = 0;
    ctx.fillRect(0, -5, core.radius + 15, 10);
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.fillStyle = '#00f3ff';
    ctx.fill();

    ctx.restore();

    for (let f of frigates) f.draw(ctx);
    for (let e of enemies) e.draw(ctx);
    for (let b of bullets) b.draw(ctx);
    for (let b of enemyBullets) b.draw(ctx);
    for (let hm of homingMissiles) hm.draw(ctx);
    for (let sb of supportBullets) sb.draw(ctx);
    for (let b of bots) b.draw(ctx);
    for (let p of particles) p.draw(ctx);
    for (let ft of floatingTexts) ft.draw(ctx);
}

function gameLoop(timestamp) {
    if (gameState === 'PLAYING') {
        processWave(timestamp);
        updateEntities(timestamp);
        drawGame(ctx);
        updateUI();
        if (!lastTime) lastTime = timestamp;
    }
    lastTime = timestamp;
    animationId = requestAnimationFrame(gameLoop);
}

// --- MARKET SİSTEMİ ---
const shopItems = [
    { id: 'heal', name: 'Çekirdek Onarım', desc: '%25 Can yeniler (Her Zaman Lazım).', max: Infinity, baseCost: 75, costMult: 1.0, type: 'heal' },
    { id: 'shield', name: 'Kalkan Duvarı', desc: 'Dış kalkan ekler veya yeniler.', max: Infinity, baseCost: 100, costMult: 1.0, type: 'shield' }, // Sabit Fiyat (CostMult 1.0)
    { id: 'fireRate', name: 'Hızlandırılmış Motor', desc: 'Atış hızını ve akıcılığını arttırır.', max: 15, baseCost: 150, costMult: 1.5, type: 'upgrade', key: 'fireRateLvl' }, // 1.3 -> 1.5 Katlanarak artar
    { id: 'multiShot', name: 'Dağılım Modülü', desc: 'Aynı anda birden fazla mermi saçar.', max: 5, baseCost: 600, costMult: 2.2, type: 'upgrade', key: 'multiShotLvl' }, // Çok agresif artış
    { id: 'pierce', name: 'Delici Mermiler', desc: 'Mermiler düşmanların içinden geçip arkadakine değer.', max: 3, baseCost: 800, costMult: 2.5, type: 'upgrade', key: 'pierceLvl' },
    { id: 'homing', name: 'Lazer Güdümlü Füze', desc: 'Otomatik füzeler fırlatan ekstra savunma kulesi.', max: 5, baseCost: 800, costMult: 2.0, type: 'upgrade', key: 'homingLvl' },
    { id: 'slowAura', name: 'Manyetik Alan', desc: 'Merkeze yaklaşan düşmanları oldukça yavaşlatır.', max: 5, baseCost: 600, costMult: 1.8, type: 'upgrade', key: 'slowAuraLvl' },
    { id: 'goldMult', name: 'Altın Çarpanı', desc: '%20 daha fazla altın.', max: 10, baseCost: 300, costMult: 1.8, type: 'upgrade', key: 'goldMultLvl' },
    { id: 'bot7000', name: 'Yoldaş "BOT 7000"', desc: 'Hafif siber-dron. (Sınırsız)', max: Infinity, baseCost: 300, costMult: 1.35, type: 'bot', key: 'bot7000' }, // Daha fazla artış
    { id: 'bot9000', name: 'İmparator "BOT 9000"', desc: 'Ağır elit dron. (Sınırsız)', max: Infinity, baseCost: 1500, costMult: 1.5, type: 'bot', key: 'bot9000' } // Ciddi artış
];

function getCost(item) {
    if (item.type === 'heal') return item.baseCost;

    let currentLvl = 0;
    if (item.type === 'upgrade' || item.type === 'bot') {
        currentLvl = core.upgrades[item.key];
    } else if (item.type === 'shield') {
        currentLvl = core.upgrades.shieldLvl;
    }
    return Math.floor(item.baseCost * Math.pow(item.costMult, currentLvl));
}

function renderMarket() {
    document.getElementById('market-gold').innerText = Math.floor(gold);
    const grid = document.getElementById('market-grid');
    grid.innerHTML = '';

    shopItems.forEach(item => {
        const cost = getCost(item);
        let currentLvl = 0;
        if (item.type === 'upgrade' || item.type === 'bot') currentLvl = core.upgrades[item.key];
        else if (item.type === 'shield') currentLvl = core.upgrades.shieldLvl;

        const isMax = currentLvl >= item.max;
        const affordable = gold >= cost && !isMax;

        const card = document.createElement('div');
        card.className = `market-item ${affordable ? 'affordable' : 'locked'}`;

        card.innerHTML = `
            <div class="item-name">${item.name}</div>
            <div class="item-desc">${item.desc}</div>
            <div class="item-level">Seviye: ${currentLvl} ${isMax ? '(MAX)' : `/ ${item.max === Infinity ? '∞' : item.max}`}</div>
            <div class="item-cost">${isMax ? 'TÜKENDİ' : cost + ' Altın'}</div>
            <button class="cyber-btn buy-btn" ${!affordable ? 'disabled' : ''}>${isMax ? 'MAX' : (gold >= cost ? 'SATIN AL' : 'YETERSİZ')}</button>
        `;

        if (affordable) {
            card.querySelector('button').addEventListener('click', () => {
                gold -= cost;
                if (item.type === 'shield') {
                    core.upgrades.shieldLvl++;
                    core.maxShield += 50;
                    core.shield = core.maxShield;
                } else if (item.type === 'upgrade') {
                    core.upgrades[item.key]++;
                } else if (item.type === 'heal') {
                    core.hp = Math.min(core.maxHp, core.hp + (core.maxHp * 0.25));
                } else if (item.type === 'bot') {
                    core.upgrades[item.key]++;
                    let bType = item.id === 'bot7000' ? 7000 : 9000;
                    let totalSimilar = bots.filter(b => b.type === bType).length + 1;
                    bots.push(new Bot(bType, totalSimilar - 1, totalSimilar));

                    let similarBots = bots.filter(b => b.type === bType);
                    similarBots.forEach((b, idx) => {
                        b.angle = (Math.PI * 2 / totalSimilar) * idx;
                    });
                }
                renderMarket();
                updateUI();
            });
        }
        grid.appendChild(card);
    });
}

function openMarket() {
    gameState = 'MARKET';
    mouse.down = false;
    document.getElementById('market-screen').classList.remove('hidden');
    renderMarket();
}

function startNextWave() {
    document.getElementById('market-screen').classList.add('hidden');
    wave++;
    enemiesToSpawn = 10 + Math.floor(wave * 4 * Math.pow(1.03, wave)); // Eskisinden bir tık daha az agresif
    enemiesSpawned = 0;
    waveActive = true;
    spawnTimer = lastTime;
    gameState = 'PLAYING';

    floatingTexts.push(new FloatingText(canvas.width / 2, canvas.height / 2 - 100, `DALGA ${wave} BAŞLIYOR...`, '#ff00ea', true));
}

function startGame() {
    gameState = 'PLAYING';
    score = 0;
    gold = 0; // Test için artırılabilir: gold = 10000;
    wave = 1;
    ultiCharge = 0;
    ultiActive = false;
    core.hp = core.maxHp;
    core.shield = core.maxShield;

    enemiesToSpawn = 10 + wave * 4;
    enemiesSpawned = 0;
    waveActive = true;
    spawnTimer = document.timeline ? document.timeline.currentTime : performance.now();

    requestAnimationFrame(gameLoop);
}

function gameOver() {
    gameState = 'GAMEOVER';
    createExplosion(core.x, core.y, '#00f3ff', 100);

    document.getElementById('go-wave').innerText = wave;
    document.getElementById('go-kills').innerText = score;
    document.getElementById('go-score').innerText = score * 10 + gold;

    setTimeout(() => {
        document.getElementById('game-over-screen').classList.remove('hidden');
    }, 1500);
}

function resetGame() {
    document.getElementById('game-over-screen').classList.add('hidden');

    enemies = [];
    bullets = [];
    enemyBullets = [];
    homingMissiles = [];
    particles = [];
    bots = [];
    supportBullets = [];
    floatingTexts = [];
    frigates = [];

    core.upgrades = {
        shieldLvl: 0,
        goldMultLvl: 0,
        fireRateLvl: 0,
        multiShotLvl: 0,
        pierceLvl: 0,
        homingLvl: 0,
        slowAuraLvl: 0,
        bot7000: 0,
        bot9000: 0
    };
    core.maxShield = 0;
    core.shield = 0;
    core.hp = core.maxHp;

    startGame();
}
