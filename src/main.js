const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const levelFileInput = document.getElementById("level-file");

const WIDTH = canvas.width;
const HEIGHT = canvas.height;
const HALF_HEIGHT = HEIGHT / 2;
const TAU = Math.PI * 2;
const FOV = Math.PI / 3;
const MAX_DEPTH = 20;
const PLAYER_RADIUS = 0.18;
const ENEMY_RADIUS = 0.24;
const MOVE_SPEED = 3.1;
const TURN_SPEED = 2.25;
const SHOOT_COOLDOWN = 0.32;
const LEVEL_URL = new URL("../levels/arena.txt", import.meta.url);

const DEFAULT_LEVEL_TEXT = `########################
#....E......#........H#
#...........#.........#
#....###....#....##...#
#....#......#.........#
#....#......#####.....#
#....#................#
#....#....E...........#
#....#.........####...#
#....#######..........#
#.........H.......E...#
#..@..................#
#............###......#
#.........E............#
########################`;

ctx.imageSmoothingEnabled = false;

const keys = new Set();
const sprites = createSprites();

const game = {
  time: 0,
  level: null,
  currentLevelName: "arena",
  currentLevelText: DEFAULT_LEVEL_TEXT,
  player: {
    x: 1.5,
    y: 1.5,
    angle: 0,
    health: 100,
    maxHealth: 100,
    hurt: 0,
    moveBob: 0,
  },
  enemies: [],
  pickups: [],
  kills: 0,
  totalEnemies: 0,
  nextShotTime: 0,
  gunKick: 0,
  muzzleFlash: 0,
  bannerText: "",
  bannerTimer: 0,
  wallDepths: new Float32Array(WIDTH),
  gameOver: false,
  cleared: false,
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeRotation(angle) {
  let next = angle % TAU;
  if (next < 0) {
    next += TAU;
  }
  return next;
}

function wrapAngle(angle) {
  let next = angle;
  while (next <= -Math.PI) {
    next += TAU;
  }
  while (next > Math.PI) {
    next -= TAU;
  }
  return next;
}

function setStatus(text) {
  statusEl.textContent = text;
}

function announce(text, duration = 1.8) {
  game.bannerText = text;
  game.bannerTimer = duration;
}

function isWallCell(level, cellX, cellY) {
  if (!level) {
    return true;
  }
  if (cellX < 0 || cellY < 0 || cellY >= level.height || cellX >= level.width) {
    return true;
  }
  return level.grid[cellY][cellX] === "#";
}

function canOccupy(level, x, y, radius) {
  const points = [
    [0, 0],
    [radius, 0],
    [-radius, 0],
    [0, radius],
    [0, -radius],
    [radius * 0.7, radius * 0.7],
    [radius * 0.7, -radius * 0.7],
    [-radius * 0.7, radius * 0.7],
    [-radius * 0.7, -radius * 0.7],
  ];

  return points.every(([offsetX, offsetY]) => {
    return !isWallCell(level, Math.floor(x + offsetX), Math.floor(y + offsetY));
  });
}

function moveWithCollision(entity, dx, dy, radius) {
  const nextX = entity.x + dx;
  const nextY = entity.y + dy;

  if (canOccupy(game.level, nextX, entity.y, radius)) {
    entity.x = nextX;
  }
  if (canOccupy(game.level, entity.x, nextY, radius)) {
    entity.y = nextY;
  }
}

function parseLevel(text) {
  const rawLines = text.replace(/\r/g, "").split("\n");
  const mapLines = rawLines.filter((line) => {
    return line.trim().length > 0 && !line.trimStart().startsWith(";");
  });

  if (mapLines.length === 0) {
    throw new Error("Level file did not contain any map rows.");
  }

  const width = Math.max(...mapLines.map((line) => line.length));
  const grid = [];
  const enemies = [];
  const pickups = [];
  let playerSpawn = null;

  const playerAngles = {
    "@": 0,
    ">": 0,
    "<": Math.PI,
    "^": -Math.PI / 2,
    v: Math.PI / 2,
  };

  mapLines.forEach((line, y) => {
    const row = [];
    const padded = line.padEnd(width, "#");

    for (let x = 0; x < width; x += 1) {
      const token = padded[x];

      if (token === "#" || token === "1") {
        row.push("#");
        continue;
      }

      if (token in playerAngles) {
        playerSpawn = {
          x: x + 0.5,
          y: y + 0.5,
          angle: playerAngles[token],
        };
        row.push(".");
        continue;
      }

      if (token === "E") {
        enemies.push({
          x: x + 0.5,
          y: y + 0.5,
          health: 75,
          maxHealth: 75,
          speed: 1.1 + ((x + y) % 3) * 0.12,
          damage: 10 + ((x + y) % 2) * 2,
          attackTimer: 0.4,
          hurt: 0,
          alive: true,
        });
        row.push(".");
        continue;
      }

      if (token === "H") {
        pickups.push({
          kind: "health",
          x: x + 0.5,
          y: y + 0.5,
          amount: 28,
          taken: false,
        });
        row.push(".");
        continue;
      }

      if (token === "." || token === " " || token === "_") {
        row.push(".");
        continue;
      }

      throw new Error(`Unsupported level token "${token}" at row ${y + 1}, column ${x + 1}.`);
    }

    grid.push(row);
  });

  if (!playerSpawn) {
    throw new Error("Level file needs a player spawn marked with @, <, >, ^, or v.");
  }

  return {
    grid,
    width,
    height: grid.length,
    playerSpawn,
    enemies,
    pickups,
  };
}

function loadLevelFromText(text, label) {
  const level = parseLevel(text);

  game.level = level;
  game.currentLevelText = text;
  game.currentLevelName = label;
  game.player.x = level.playerSpawn.x;
  game.player.y = level.playerSpawn.y;
  game.player.angle = level.playerSpawn.angle;
  game.player.health = game.player.maxHealth;
  game.player.hurt = 0;
  game.player.moveBob = 0;
  game.enemies = level.enemies;
  game.pickups = level.pickups;
  game.kills = 0;
  game.totalEnemies = level.enemies.length;
  game.nextShotTime = 0;
  game.gunKick = 0;
  game.muzzleFlash = 0;
  game.bannerTimer = 0;
  game.gameOver = false;
  game.cleared = false;

  setStatus(`Loaded ${label}. Legend: # wall, @ spawn, E enemy, H medkit.`);
  announce(`Entered ${label}.`, 1.4);
}

function restartLevel() {
  loadLevelFromText(game.currentLevelText, game.currentLevelName);
}

// DDA ray stepping keeps the core wall casting fast enough for a simple canvas renderer.
function castRayFrom(originX, originY, angle, maxDepth = MAX_DEPTH) {
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  let cellX = Math.floor(originX);
  let cellY = Math.floor(originY);

  const deltaDistX = dirX === 0 ? 1e30 : Math.abs(1 / dirX);
  const deltaDistY = dirY === 0 ? 1e30 : Math.abs(1 / dirY);

  let stepX;
  let stepY;
  let sideDistX;
  let sideDistY;

  if (dirX < 0) {
    stepX = -1;
    sideDistX = (originX - cellX) * deltaDistX;
  } else {
    stepX = 1;
    sideDistX = (cellX + 1 - originX) * deltaDistX;
  }

  if (dirY < 0) {
    stepY = -1;
    sideDistY = (originY - cellY) * deltaDistY;
  } else {
    stepY = 1;
    sideDistY = (cellY + 1 - originY) * deltaDistY;
  }

  let side = 0;
  let distance = 0;

  while (distance < maxDepth) {
    if (sideDistX < sideDistY) {
      cellX += stepX;
      distance = sideDistX;
      sideDistX += deltaDistX;
      side = 0;
    } else {
      cellY += stepY;
      distance = sideDistY;
      sideDistY += deltaDistY;
      side = 1;
    }

    if (cellX < 0 || cellY < 0 || cellX >= game.level.width || cellY >= game.level.height) {
      break;
    }

    if (isWallCell(game.level, cellX, cellY)) {
      const hitX = originX + dirX * distance;
      const hitY = originY + dirY * distance;
      const textureOffset = side === 0 ? hitY - Math.floor(hitY) : hitX - Math.floor(hitX);

      return {
        hit: true,
        distance,
        side,
        hitX,
        hitY,
        textureOffset,
      };
    }
  }

  return {
    hit: false,
    distance: maxDepth,
    side,
    hitX: originX + dirX * maxDepth,
    hitY: originY + dirY * maxDepth,
    textureOffset: 0,
  };
}

function hasLineOfSight(fromX, fromY, toX, toY) {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const distance = Math.hypot(dx, dy);

  if (distance < 0.001) {
    return true;
  }

  const hit = castRayFrom(fromX, fromY, Math.atan2(dy, dx), distance + 0.05);
  return !hit.hit || hit.distance >= distance - 0.05;
}

function collectPickups() {
  for (const pickup of game.pickups) {
    if (pickup.taken) {
      continue;
    }

    const distance = Math.hypot(game.player.x - pickup.x, game.player.y - pickup.y);
    if (distance > 0.5) {
      continue;
    }

    if (pickup.kind === "health" && game.player.health < game.player.maxHealth) {
      pickup.taken = true;
      game.player.health = clamp(game.player.health + pickup.amount, 0, game.player.maxHealth);
      announce("Medkit collected.", 1.2);
    }
  }
}

function updateEnemies(deltaTime) {
  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }

    enemy.hurt = Math.max(0, enemy.hurt - deltaTime * 5);
    enemy.attackTimer = Math.max(0, enemy.attackTimer - deltaTime);

    const toPlayerX = game.player.x - enemy.x;
    const toPlayerY = game.player.y - enemy.y;
    const distance = Math.hypot(toPlayerX, toPlayerY);
    const canSeePlayer = distance < 9 && hasLineOfSight(enemy.x, enemy.y, game.player.x, game.player.y);

    if (distance > 0.85) {
      const moveScale = canSeePlayer ? 1 : 0.45;
      const step = enemy.speed * moveScale * deltaTime;
      moveWithCollision(
        enemy,
        (toPlayerX / Math.max(distance, 0.001)) * step,
        (toPlayerY / Math.max(distance, 0.001)) * step,
        ENEMY_RADIUS
      );
    }

    if (canSeePlayer && distance < 0.95 && enemy.attackTimer <= 0) {
      enemy.attackTimer = 0.9;
      game.player.health = Math.max(0, game.player.health - enemy.damage);
      game.player.hurt = 1;
      announce(`Took ${enemy.damage} damage.`, 0.8);

      if (game.player.health <= 0) {
        game.gameOver = true;
        announce("You went down. Press R to restart.", 4);
        break;
      }
    }
  }

  if (!game.cleared && game.enemies.every((enemy) => !enemy.alive)) {
    game.cleared = true;
    announce("Area clear. Press R to run it again.", 3.5);
  }
}

function tryShoot() {
  if (!game.level || game.gameOver) {
    return;
  }

  if (game.time < game.nextShotTime) {
    return;
  }

  game.nextShotTime = game.time + SHOOT_COOLDOWN;
  game.gunKick = 1;
  game.muzzleFlash = 1;

  const wallHit = castRayFrom(game.player.x, game.player.y, game.player.angle, MAX_DEPTH);
  const wallDistance = wallHit.hit ? wallHit.distance : MAX_DEPTH;
  const forwardX = Math.cos(game.player.angle);
  const forwardY = Math.sin(game.player.angle);

  let target = null;
  let targetDistance = wallDistance;

  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }

    const offsetX = enemy.x - game.player.x;
    const offsetY = enemy.y - game.player.y;
    const forwardDistance = offsetX * forwardX + offsetY * forwardY;

    if (forwardDistance <= 0 || forwardDistance >= targetDistance) {
      continue;
    }

    const sideDistance = Math.abs((-forwardY * offsetX) + (forwardX * offsetY));
    if (sideDistance > ENEMY_RADIUS + 0.12) {
      continue;
    }

    if (!hasLineOfSight(game.player.x, game.player.y, enemy.x, enemy.y)) {
      continue;
    }

    target = enemy;
    targetDistance = forwardDistance;
  }

  if (!target) {
    announce("Miss.", 0.45);
    return;
  }

  target.health -= 34;
  target.hurt = 1;

  if (target.health <= 0) {
    target.alive = false;
    game.kills += 1;
    announce(`Enemy down (${game.kills}/${game.totalEnemies}).`, 1.5);
    return;
  }

  announce("Hit.", 0.55);
}

function update(deltaTime) {
  if (!game.level) {
    return;
  }

  game.time += deltaTime;
  game.bannerTimer = Math.max(0, game.bannerTimer - deltaTime);
  game.player.hurt = Math.max(0, game.player.hurt - deltaTime * 2.2);
  game.gunKick = Math.max(0, game.gunKick - deltaTime * 5.8);
  game.muzzleFlash = Math.max(0, game.muzzleFlash - deltaTime * 11);

  if (game.gameOver) {
    return;
  }

  let turn = 0;
  if (keys.has("ArrowLeft")) {
    turn -= 1;
  }
  if (keys.has("ArrowRight")) {
    turn += 1;
  }

  game.player.angle = normalizeRotation(game.player.angle + turn * TURN_SPEED * deltaTime);

  let forward = 0;
  let strafe = 0;

  if (keys.has("KeyW") || keys.has("ArrowUp")) {
    forward += 1;
  }
  if (keys.has("KeyS") || keys.has("ArrowDown")) {
    forward -= 1;
  }
  if (keys.has("KeyD")) {
    strafe += 1;
  }
  if (keys.has("KeyA")) {
    strafe -= 1;
  }

  const moveMagnitude = Math.hypot(forward, strafe);
  if (moveMagnitude > 0) {
    const speed = (MOVE_SPEED * deltaTime) / moveMagnitude;
    const forwardX = Math.cos(game.player.angle);
    const forwardY = Math.sin(game.player.angle);
    const strafeX = Math.cos(game.player.angle + Math.PI / 2);
    const strafeY = Math.sin(game.player.angle + Math.PI / 2);

    moveWithCollision(
      game.player,
      (forwardX * forward + strafeX * strafe) * speed,
      (forwardY * forward + strafeY * strafe) * speed,
      PLAYER_RADIUS
    );

    game.player.moveBob += deltaTime * 8.5;
  }

  collectPickups();
  updateEnemies(deltaTime);
}

function renderSkyAndFloor() {
  const skyGradient = ctx.createLinearGradient(0, 0, 0, HALF_HEIGHT);
  skyGradient.addColorStop(0, "#17344a");
  skyGradient.addColorStop(0.55, "#284c61");
  skyGradient.addColorStop(1, "#6b7354");
  ctx.fillStyle = skyGradient;
  ctx.fillRect(0, 0, WIDTH, HALF_HEIGHT);

  const floorGradient = ctx.createLinearGradient(0, HALF_HEIGHT, 0, HEIGHT);
  floorGradient.addColorStop(0, "#3d3026");
  floorGradient.addColorStop(0.7, "#211c19");
  floorGradient.addColorStop(1, "#0b0b0c");
  ctx.fillStyle = floorGradient;
  ctx.fillRect(0, HALF_HEIGHT, WIDTH, HALF_HEIGHT);

  ctx.fillStyle = "rgba(255, 223, 148, 0.08)";
  ctx.beginPath();
  ctx.arc(WIDTH * 0.78, HALF_HEIGHT * 0.35, 34, 0, TAU);
  ctx.fill();
}

function renderWalls() {
  for (let x = 0; x < WIDTH; x += 1) {
    const cameraX = (x / WIDTH) * 2 - 1;
    const rayAngle = game.player.angle + Math.atan(cameraX * Math.tan(FOV / 2));
    const hit = castRayFrom(game.player.x, game.player.y, rayAngle, MAX_DEPTH);
    const correctedDistance = Math.max(0.001, hit.distance * Math.cos(rayAngle - game.player.angle));

    game.wallDepths[x] = correctedDistance;

    if (!hit.hit) {
      continue;
    }

    const lineHeight = Math.min(HEIGHT * 1.8, HEIGHT / correctedDistance);
    const top = Math.floor(HALF_HEIGHT - lineHeight / 2);
    const brightness = clamp(1 - correctedDistance / MAX_DEPTH, 0.16, 1);
    const stripe = 0.82 + 0.18 * Math.sin(hit.textureOffset * Math.PI * 4);
    const sideShade = hit.side === 1 ? 0.8 : 1;

    const red = Math.floor((40 + 72 * brightness * stripe) * sideShade);
    const green = Math.floor((95 + 100 * brightness * stripe) * sideShade);
    const blue = Math.floor((128 + 108 * brightness * stripe) * sideShade);

    ctx.fillStyle = `rgb(${red}, ${green}, ${blue})`;
    ctx.fillRect(x, top, 1, lineHeight);

    if (lineHeight < HEIGHT) {
      ctx.fillStyle = `rgba(0, 0, 0, ${clamp(correctedDistance / MAX_DEPTH, 0.1, 0.7)})`;
      ctx.fillRect(x, top + lineHeight, 1, HEIGHT - (top + lineHeight));
    }
  }
}

// Sprites are billboarded and depth-clipped one column at a time so enemies can hide behind walls.
function renderSprites() {
  const spriteQueue = [];

  for (const pickup of game.pickups) {
    if (!pickup.taken) {
      spriteQueue.push({
        type: "pickup",
        x: pickup.x,
        y: pickup.y,
        scale: 0.62,
        image: sprites.medkit,
        entity: pickup,
      });
    }
  }

  for (const enemy of game.enemies) {
    if (enemy.alive) {
      spriteQueue.push({
        type: "enemy",
        x: enemy.x,
        y: enemy.y,
        scale: 0.95,
        image: enemy.hurt > 0 ? sprites.enemyHurt : sprites.enemy,
        entity: enemy,
      });
    }
  }

  spriteQueue.sort((left, right) => {
    const leftDistance = Math.hypot(left.x - game.player.x, left.y - game.player.y);
    const rightDistance = Math.hypot(right.x - game.player.x, right.y - game.player.y);
    return rightDistance - leftDistance;
  });

  for (const sprite of spriteQueue) {
    const dx = sprite.x - game.player.x;
    const dy = sprite.y - game.player.y;
    const distance = Math.hypot(dx, dy);
    const angleToSprite = Math.atan2(dy, dx);
    const relativeAngle = wrapAngle(angleToSprite - game.player.angle);
    const depth = Math.cos(relativeAngle) * distance;

    if (Math.abs(relativeAngle) > FOV * 0.7 || depth <= 0.08) {
      continue;
    }

    const screenX = WIDTH / 2 + (Math.tan(relativeAngle) / Math.tan(FOV / 2)) * (WIDTH / 2);
    const size = Math.min(HEIGHT * 1.4, (HEIGHT / depth) * sprite.scale);
    const left = Math.round(screenX - size / 2);
    const top = Math.round(HALF_HEIGHT - size * 0.5);
    const right = Math.round(left + size);

    for (let x = Math.max(0, left); x < Math.min(WIDTH, right); x += 1) {
      if (depth >= game.wallDepths[x]) {
        continue;
      }

      const sourceX = Math.floor(((x - left) / size) * sprite.image.width);
      ctx.drawImage(
        sprite.image,
        sourceX,
        0,
        1,
        sprite.image.height,
        x,
        top,
        1,
        size
      );
    }

    if (sprite.type === "enemy" && sprite.entity.health < sprite.entity.maxHealth) {
      const barWidth = Math.max(20, size * 0.45);
      const barX = screenX - barWidth / 2;
      const barY = top - 10;
      const ratio = clamp(sprite.entity.health / sprite.entity.maxHealth, 0, 1);

      ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
      ctx.fillRect(barX, barY, barWidth, 4);
      ctx.fillStyle = "#ff6e63";
      ctx.fillRect(barX + 1, barY + 1, (barWidth - 2) * ratio, 2);
    }
  }
}

function renderWeapon() {
  const bobY = Math.sin(game.player.moveBob) * 4;
  const bobX = Math.cos(game.player.moveBob * 0.5) * 3;
  const kick = Math.sin(game.gunKick * Math.PI) * 16;

  ctx.save();
  ctx.translate(WIDTH / 2 + bobX, HEIGHT - 28 + bobY + kick);

  ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
  ctx.beginPath();
  ctx.ellipse(0, 18, 90, 22, 0, 0, TAU);
  ctx.fill();

  ctx.fillStyle = "#4b3428";
  ctx.fillRect(-24, -12, 48, 46);

  ctx.fillStyle = "#7e8b93";
  ctx.fillRect(-58, -42, 116, 26);
  ctx.fillStyle = "#cfd7dc";
  ctx.fillRect(-10, -54, 52, 10);
  ctx.fillStyle = "#262a2d";
  ctx.fillRect(24, -38, 26, 10);
  ctx.fillRect(-50, -36, 44, 8);

  if (game.muzzleFlash > 0.02) {
    const flashScale = 0.5 + game.muzzleFlash * 0.5;
    ctx.fillStyle = `rgba(255, 232, 173, ${0.25 + game.muzzleFlash * 0.45})`;
    ctx.beginPath();
    ctx.moveTo(60, -31);
    ctx.lineTo(95 * flashScale, -48);
    ctx.lineTo(108 * flashScale, -31);
    ctx.lineTo(94 * flashScale, -14);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function renderCrosshair() {
  ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(WIDTH / 2 - 10, HALF_HEIGHT);
  ctx.lineTo(WIDTH / 2 - 3, HALF_HEIGHT);
  ctx.moveTo(WIDTH / 2 + 3, HALF_HEIGHT);
  ctx.lineTo(WIDTH / 2 + 10, HALF_HEIGHT);
  ctx.moveTo(WIDTH / 2, HALF_HEIGHT - 10);
  ctx.lineTo(WIDTH / 2, HALF_HEIGHT - 3);
  ctx.moveTo(WIDTH / 2, HALF_HEIGHT + 3);
  ctx.lineTo(WIDTH / 2, HALF_HEIGHT + 10);
  ctx.stroke();
}

function renderMinimap() {
  const scale = 9;
  const mapWidth = game.level.width * scale;
  const mapHeight = game.level.height * scale;
  const originX = WIDTH - mapWidth - 16;
  const originY = 16;

  ctx.fillStyle = "rgba(4, 7, 10, 0.72)";
  ctx.fillRect(originX - 8, originY - 8, mapWidth + 16, mapHeight + 16);

  for (let y = 0; y < game.level.height; y += 1) {
    for (let x = 0; x < game.level.width; x += 1) {
      ctx.fillStyle = game.level.grid[y][x] === "#" ? "#9ec3d1" : "#13212b";
      ctx.fillRect(originX + x * scale, originY + y * scale, scale - 1, scale - 1);
    }
  }

  for (const pickup of game.pickups) {
    if (pickup.taken) {
      continue;
    }
    ctx.fillStyle = "#ff7b7b";
    ctx.fillRect(originX + pickup.x * scale - 2, originY + pickup.y * scale - 2, 4, 4);
  }

  for (const enemy of game.enemies) {
    if (!enemy.alive) {
      continue;
    }
    ctx.fillStyle = "#e0bd6f";
    ctx.fillRect(originX + enemy.x * scale - 2, originY + enemy.y * scale - 2, 4, 4);
  }

  ctx.fillStyle = "#73f2a7";
  ctx.beginPath();
  ctx.arc(originX + game.player.x * scale, originY + game.player.y * scale, 3, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = "#73f2a7";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(originX + game.player.x * scale, originY + game.player.y * scale);
  ctx.lineTo(
    originX + (game.player.x + Math.cos(game.player.angle) * 0.9) * scale,
    originY + (game.player.y + Math.sin(game.player.angle) * 0.9) * scale
  );
  ctx.stroke();
}

function renderHud() {
  const healthRatio = clamp(game.player.health / game.player.maxHealth, 0, 1);
  const barWidth = 220;
  const barHeight = 18;
  const barX = 16;
  const barY = HEIGHT - 32;

  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.fillRect(barX - 4, barY - 4, barWidth + 8, barHeight + 8);

  ctx.fillStyle = "#331519";
  ctx.fillRect(barX, barY, barWidth, barHeight);
  ctx.fillStyle = healthRatio > 0.35 ? "#ff6e63" : "#ffd166";
  ctx.fillRect(barX, barY, barWidth * healthRatio, barHeight);

  ctx.fillStyle = "#f6fafc";
  ctx.font = "bold 14px monospace";
  ctx.fillText(`HEALTH ${Math.ceil(game.player.health)}`, barX + 8, barY + 13);
  ctx.fillText(`KILLS ${game.kills}/${game.totalEnemies}`, 16, 24);
  ctx.fillText(game.currentLevelName, 16, 46);
  ctx.fillText("WASD move  ARROWS turn  SPACE shoot  L load  R restart", 16, HEIGHT - 52);

  if (game.bannerTimer > 0) {
    const alpha = clamp(game.bannerTimer, 0, 1);
    const textWidth = ctx.measureText(game.bannerText).width + 32;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.38 * alpha + 0.15})`;
    ctx.fillRect((WIDTH - textWidth) / 2, 18, textWidth, 28);
    ctx.fillStyle = `rgba(255, 244, 212, ${0.8 * alpha + 0.2})`;
    ctx.fillText(game.bannerText, (WIDTH - textWidth) / 2 + 16, 37);
  }

  if (game.player.hurt > 0.02) {
    ctx.fillStyle = `rgba(175, 22, 22, ${game.player.hurt * 0.25})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  if (game.gameOver) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#ffd8d2";
    ctx.font = "bold 30px monospace";
    ctx.fillText("YOU DIED", WIDTH / 2 - 90, HALF_HEIGHT - 6);
    ctx.font = "bold 16px monospace";
    ctx.fillText("Press R to restart the current map.", WIDTH / 2 - 170, HALF_HEIGHT + 28);
  }
}

function render() {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);

  if (!game.level) {
    ctx.fillStyle = "#0b1014";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = "#dde9f0";
    ctx.font = "bold 22px monospace";
    ctx.fillText("Loading level...", WIDTH / 2 - 90, HALF_HEIGHT);
    return;
  }

  renderSkyAndFloor();
  renderWalls();
  renderSprites();
  renderCrosshair();
  renderWeapon();
  renderMinimap();
  renderHud();
}

function createSprite(size, drawFn) {
  const sprite = document.createElement("canvas");
  sprite.width = size;
  sprite.height = size;
  const spriteCtx = sprite.getContext("2d");
  drawFn(spriteCtx, size);
  return sprite;
}

function createEnemySprite(primary, glow) {
  return createSprite(64, (spriteCtx, size) => {
    spriteCtx.clearRect(0, 0, size, size);

    spriteCtx.fillStyle = "rgba(0, 0, 0, 0.2)";
    spriteCtx.beginPath();
    spriteCtx.ellipse(size / 2, size * 0.88, size * 0.22, size * 0.08, 0, 0, TAU);
    spriteCtx.fill();

    spriteCtx.fillStyle = primary;
    spriteCtx.fillRect(size * 0.24, size * 0.32, size * 0.52, size * 0.28);
    spriteCtx.fillRect(size * 0.3, size * 0.58, size * 0.16, size * 0.18);
    spriteCtx.fillRect(size * 0.54, size * 0.58, size * 0.16, size * 0.18);

    spriteCtx.fillStyle = "#1b262d";
    spriteCtx.fillRect(size * 0.31, size * 0.16, size * 0.38, size * 0.2);

    spriteCtx.fillStyle = glow;
    spriteCtx.fillRect(size * 0.34, size * 0.22, size * 0.09, size * 0.06);
    spriteCtx.fillRect(size * 0.57, size * 0.22, size * 0.09, size * 0.06);

    spriteCtx.fillStyle = "#d5dee4";
    spriteCtx.fillRect(size * 0.45, size * 0.35, size * 0.1, size * 0.18);
    spriteCtx.fillRect(size * 0.19, size * 0.37, size * 0.09, size * 0.07);
    spriteCtx.fillRect(size * 0.72, size * 0.37, size * 0.09, size * 0.07);
  });
}

function createSprites() {
  return {
    enemy: createEnemySprite("#4f616b", "#87effa"),
    enemyHurt: createEnemySprite("#824949", "#ffd19a"),
    medkit: createSprite(48, (spriteCtx, size) => {
      spriteCtx.clearRect(0, 0, size, size);
      spriteCtx.fillStyle = "rgba(0, 0, 0, 0.2)";
      spriteCtx.beginPath();
      spriteCtx.ellipse(size / 2, size * 0.82, size * 0.22, size * 0.08, 0, 0, TAU);
      spriteCtx.fill();

      spriteCtx.fillStyle = "#f1f7f9";
      spriteCtx.fillRect(size * 0.2, size * 0.22, size * 0.6, size * 0.45);
      spriteCtx.fillStyle = "#e54a5f";
      spriteCtx.fillRect(size * 0.42, size * 0.3, size * 0.16, size * 0.28);
      spriteCtx.fillRect(size * 0.31, size * 0.41, size * 0.38, size * 0.16);
      spriteCtx.fillStyle = "#a4d08d";
      spriteCtx.fillRect(size * 0.3, size * 0.68, size * 0.4, size * 0.07);
    }),
  };
}

window.addEventListener("keydown", (event) => {
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(event.code)) {
    event.preventDefault();
  }

  if (event.code === "KeyL") {
    event.preventDefault();
    levelFileInput.click();
    return;
  }

  if (event.code === "KeyR") {
    event.preventDefault();
    restartLevel();
    return;
  }

  keys.add(event.code);

  if (event.code === "Space") {
    tryShoot();
  }
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
});

canvas.addEventListener("mousedown", () => {
  tryShoot();
});

levelFileInput.addEventListener("change", async (event) => {
  const [file] = event.target.files ?? [];
  if (!file) {
    return;
  }

  try {
    const text = await file.text();
    loadLevelFromText(text, file.name);
  } catch (error) {
    setStatus(`Could not load ${file.name}: ${error.message}`);
  } finally {
    levelFileInput.value = "";
  }
});

async function boot() {
  setStatus("Loading bundled level...");

  try {
    const response = await fetch(LEVEL_URL);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const text = await response.text();
    loadLevelFromText(text, "levels/arena.txt");
  } catch (error) {
    loadLevelFromText(DEFAULT_LEVEL_TEXT, "fallback arena");
    setStatus("Using fallback arena. The bundled text level could not be fetched, so press L to load a map.");
    console.warn(error);
  }
}

let lastFrame = performance.now();

function frame(now) {
  const deltaTime = Math.min(0.033, (now - lastFrame) / 1000);
  lastFrame = now;

  update(deltaTime);
  render();
  requestAnimationFrame(frame);
}

boot().catch((error) => {
  setStatus(`Startup failed: ${error.message}`);
});

requestAnimationFrame(frame);
