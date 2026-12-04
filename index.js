// ============================================================================
// ISLA BRAVA - bot de aprobaciones
//
// El servidor FiveM (recurso isla_aprobaciones) guarda lo que el staff quiere
// dar (dinero, coins, armas, carros, objetos VIP). Este bot lo publica en un
// canal de Discord con botones Aprobar / Rechazar y manda la decision al
// servidor, que entrega lo aprobado.
//
// No usa la base de datos: habla con la API firmada del servidor, asi que
// puede estar alojado en cualquier sitio (Veltramon, otro VPS, tu PC...).
//
// Configuracion: variables de entorno (ver .env.example) o config.json.
// ============================================================================

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
    Client, GatewayIntentBits, Events, EmbedBuilder,
    ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
} = require('discord.js');

// ── Configuracion ────────────────────────────────────────────────────────────

let archivo = {};
const rutaConfig = path.join(__dirname, 'config.json');
if (fs.existsSync(rutaConfig)) {
    try {
        archivo = JSON.parse(fs.readFileSync(rutaConfig, 'utf8'));
    } catch (err) {
        console.error(`[aprobaciones] config.json no es válido: ${err.message}`);
        process.exit(1);
    }
}

const env = process.env;
const lista = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((s) => String(s).trim()).filter(Boolean);

const CFG = {
    token: env.DISCORD_TOKEN || archivo.token || '',
    canal: env.CANAL_ID || archivo.canal || '',
    duenos: lista(env.DUENOS || archivo.duenos),
    apiUrl: (env.API_URL || archivo.apiUrl || '').replace(/\/+$/, ''),
    secreto: env.API_SECRETO || archivo.apiSecreto || '',
    mencionar: String(env.MENCIONAR_DUENOS ?? archivo.mencionarDuenos ?? 'true') !== 'false',
    cada: Math.max(3, Number(env.REVISAR_SEGUNDOS || archivo.revisarCadaSegundos) || 5) * 1000,
    zona: String(env.ZONA_HORARIA || archivo.zonaHoraria || 'America/Santo_Domingo').trim(),
    offset: Number.isFinite(Number(env.UTC_OFFSET ?? archivo.utcOffset)) && (env.UTC_OFFSET ?? archivo.utcOffset) !== ''
        ? Number(env.UTC_OFFSET ?? archivo.utcOffset) : -4,
};

const faltan = [];
if (!CFG.token || CFG.token.startsWith('PON_AQUI')) faltan.push('DISCORD_TOKEN');
if (!/^\d{15,22}$/.test(CFG.canal)) faltan.push('CANAL_ID');
if (CFG.duenos.length === 0) faltan.push('DUENOS');
if (!/^https?:\/\//.test(CFG.apiUrl)) faltan.push('API_URL');
if (CFG.secreto.length < 32) faltan.push('API_SECRETO');
if (faltan.length) {
    console.error(`[aprobaciones] Falta configurar: ${faltan.join(', ')} (variables de entorno o config.json)`);
    process.exit(1);
}

const DUENOS = new Set(CFG.duenos);

// ── API del servidor FiveM ───────────────────────────────────────────────────

async function api(ruta, datos = {}) {
    const cuerpo = JSON.stringify(datos);
    const tiempo = String(Math.floor(Date.now() / 1000));
    const firma = crypto.createHmac('sha256', CFG.secreto).update(`${tiempo}.${ruta}.${cuerpo}`).digest('hex');
    const r = await fetch(CFG.apiUrl + ruta, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-isla-tiempo': tiempo, 'x-isla-firma': firma },
        body: cuerpo,
        signal: AbortSignal.timeout(10000),
    });
    const texto = await r.text();
    if (!r.ok) throw new Error(`API ${ruta}: HTTP ${r.status} ${texto.slice(0, 150)}`);
    return JSON.parse(texto);
}

// ── Formato ──────────────────────────────────────────────────────────────────

const COLOR = {
    pendiente: 0xf59e0b, aprobado: 0x22c55e, entregando: 0x22c55e, entregado: 0x15803d,
    rechazado: 0xef4444, caducado: 0x6b7280, fallido: 0x991b1b,
};
const ESTADO = {
    pendiente: '⏳ Esperando a un dueño',
    aprobado: '✅ Aprobada · se entregará cuando se conecte',
    entregando: '✅ Aprobada · entregando…',
    entregado: '✅ Aprobada y entregada',
    rechazado: '❌ Rechazada',
    caducado: '⌛ Caducada (nadie la revisó a tiempo)',
    fallido: '⚠️ Aprobada, pero falló la entrega (revisar a mano)',
};
const TIPO = { dinero: '💰 Dinero', item: '🎁 Objeto', carro: '🚗 Carro' };

function miles(n) {
    return String(Math.floor(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

// Algunos hostings traen Node sin zonas horarias y dan "Invalid time zone".
// Si la zona no existe, se usa un desfase fijo (UTC_OFFSET, por defecto -4 = Santo Domingo / Puerto Rico).
let formatoFecha = null;
try {
    formatoFecha = new Intl.DateTimeFormat('es-ES', { timeZone: CFG.zona, dateStyle: 'short', timeStyle: 'short' });
    formatoFecha.format(new Date());
} catch (_) {
    formatoFecha = null;
    console.warn(`[aprobaciones] La zona horaria "${CFG.zona}" no existe en este hosting: uso UTC${CFG.offset >= 0 ? '+' : ''}${CFG.offset}`);
}

const dos = (n) => String(n).padStart(2, '0');

// oxmysql devuelve las fechas como milisegundos; por si acaso tambien acepta texto
function fecha(v) {
    if (v == null || v === '') return '';
    const d = typeof v === 'number' ? new Date(v) : new Date(String(v).replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) return String(v);
    if (formatoFecha) return formatoFecha.format(d);
    const l = new Date(d.getTime() + CFG.offset * 3600 * 1000);
    return `${dos(l.getUTCDate())}/${dos(l.getUTCMonth() + 1)}/${String(l.getUTCFullYear()).slice(2)} ${dos(l.getUTCHours())}:${dos(l.getUTCMinutes())}`;
}

function que(f) {
    if (f.tipo === 'dinero') {
        return `${f.modo === 'fijar' ? 'Fijar ' : ''}**${f.etiqueta || f.cuenta}: $${miles(f.cantidad)}**`;
    }
    if (f.tipo === 'carro') return `**${f.etiqueta || f.item}**`;
    return `**${miles(f.cantidad)}x ${f.etiqueta || f.item}**${f.etiqueta && f.etiqueta !== f.item ? ` (\`${f.item}\`)` : ''}`;
}

// La misma persona (misma licencia de Rockstar), aunque sea otro personaje
function licencia(id) {
    const s = String(id || '');
    const i = s.indexOf(':');
    return i >= 0 ? s.slice(i + 1) : s;
}
function mismaPersona(f) {
    const obj = licencia(f.objetivo_identifier);
    return obj !== '' && (obj === licencia(f.staff_identifier) || obj === licencia(f.staff_license));
}

function embed(f) {
    let extra = {};
    try { extra = f.extra ? JSON.parse(f.extra) : {}; } catch (_) { /* sin extra */ }

    const discordStaff = f.staff_discord ? ` · <@${String(f.staff_discord).replace('discord:', '')}>` : '';
    const e = new EmbedBuilder()
        .setColor(COLOR[f.estado] ?? 0x6b7280)
        .setTitle(`Solicitud #${f.id} · ${TIPO[f.tipo] || f.tipo}`)
        .setDescription(que(f) + (mismaPersona(f) ? '\n⚠️ **Se lo está dando a sí mismo (o a otro personaje suyo).**' : ''))
        .addFields(
            { name: 'Lo da (staff)', value: `${f.staff_nombre || '?'}${f.staff_personaje ? ` · ${f.staff_personaje}` : ''}${discordStaff}`, inline: true },
            { name: 'Lo recibe', value: `${f.objetivo_personaje || '?'}${f.objetivo_nombre ? ` · ${f.objetivo_nombre}` : ''}${extra.objetivoId ? ` (ID ${extra.objetivoId})` : ''}`, inline: true },
            { name: 'Desde', value: f.origen || '?', inline: true },
        );

    if (f.tipo === 'dinero' && f.modo === 'fijar' && extra.antes != null) {
        e.addFields({ name: 'Ahora tiene', value: `$${miles(extra.antes)}`, inline: true });
    }
    if (f.tipo === 'carro' && extra.garaje) e.addFields({ name: 'Garaje', value: String(extra.garaje), inline: true });
    if (extra.detalle) e.addFields({ name: 'Detalle', value: String(extra.detalle).slice(0, 200) });

    let estado = ESTADO[f.estado] || f.estado;
    if (f.decidido_por) estado += `\npor **${f.decidido_por}**${f.decidido_en ? ` · ${fecha(f.decidido_en)}` : ''}`;
    if (f.resultado && f.estado !== 'pendiente') estado += `\n${f.resultado}`;
    e.addFields({ name: 'Estado', value: estado });
    e.setFooter({ text: `Personaje: ${f.objetivo_identifier} · Pedida: ${fecha(f.creado)}` });
    return e;
}

function botones(f) {
    if (f.estado !== 'pendiente') return [];
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`apr:${f.id}`).setLabel('Aprobar').setEmoji('✅').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`rec:${f.id}`).setLabel('Rechazar').setEmoji('❌').setStyle(ButtonStyle.Danger),
    )];
}

// ── Sincronizar ─────────────────────────────────────────────────────────────

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
let canal = null;
let ocupado = false;
let ultimoError = '';

async function ciclo() {
    if (ocupado || !canal) return;
    ocupado = true;
    try {
        const { nuevas = [], cambios = [] } = await api('/sync');

        for (const f of nuevas) {
            const msg = await canal.send({
                content: CFG.mencionar ? [...DUENOS].map((id) => `<@${id}>`).join(' ') : undefined,
                embeds: [embed(f)],
                components: botones(f),
                allowedMentions: { users: CFG.mencionar ? [...DUENOS] : [] },
            });
            await api('/marcar', { id: f.id, discordMsg: msg.id, discordEstado: f.estado });
            console.log(`[aprobaciones] publicada #${f.id}`);
        }

        // Cambios de estado (entregada, caducada, fallo...): se actualiza el mensaje
        for (const f of cambios) {
            try {
                const msg = await canal.messages.fetch(f.discord_msg);
                await msg.edit({ embeds: [embed(f)], components: botones(f) });
            } catch (err) {
                console.warn(`[aprobaciones] no se pudo editar el mensaje de #${f.id}: ${err.message}`);
            }
            await api('/marcar', { id: f.id, discordEstado: f.estado });
        }

        if (ultimoError) {
            console.log('[aprobaciones] conexión con el servidor recuperada');
            ultimoError = '';
        }
    } catch (err) {
        // Si el servidor FiveM esta reiniciando, no se llena el log con el mismo error
        if (err.message !== ultimoError) console.error(`[aprobaciones] ${err.message}`);
        ultimoError = err.message;
    } finally {
        ocupado = false;
    }
}

// ── Botones ─────────────────────────────────────────────────────────────────

client.on(Events.InteractionCreate, async (it) => {
    if (!it.isButton()) return;
    const m = /^(apr|rec):(\d+)$/.exec(it.customId);
    if (!m) return;

    if (!DUENOS.has(it.user.id)) {
        await it.reply({ content: 'Solo los dueños pueden aprobar o rechazar.', flags: MessageFlags.Ephemeral });
        console.warn(`[aprobaciones] ${it.user.tag} (${it.user.id}) intentó decidir la #${m[2]} sin ser dueño`);
        return;
    }

    const id = Number(m[2]);
    const estado = m[1] === 'apr' ? 'aprobado' : 'rechazado';
    const quien = it.member?.displayName || it.user.globalName || it.user.username;

    try {
        await it.deferUpdate();
        const r = await api('/decidir', { id, estado, por: quien, porId: it.user.id });
        if (r.error) {
            await it.followUp({ content: `No se pudo guardar: ${r.error}.`, flags: MessageFlags.Ephemeral });
            return;
        }
        if (!r.fila) {
            await it.followUp({ content: 'Esa solicitud ya no existe.', flags: MessageFlags.Ephemeral });
            return;
        }
        await it.editReply({ embeds: [embed(r.fila)], components: botones(r.fila) });
        await api('/marcar', { id, discordEstado: r.fila.estado });
        if (r.cambiada) {
            console.log(`[aprobaciones] #${id} ${estado} por ${quien} (${it.user.id})`);
        } else {
            await it.followUp({ content: `Ya estaba decidida: ${ESTADO[r.fila.estado] || r.fila.estado}.`, flags: MessageFlags.Ephemeral });
        }
    } catch (err) {
        console.error(`[aprobaciones] error al decidir #${id}: ${err.message}`);
        await it.followUp({
            content: 'No se pudo hablar con el servidor del juego. Prueba otra vez en un momento.',
            flags: MessageFlags.Ephemeral,
        }).catch(() => {});
    }
});

client.once(Events.ClientReady, async (c) => {
    try {
        canal = await c.channels.fetch(CFG.canal);
    } catch (err) {
        console.error(`[aprobaciones] No encuentro el canal ${CFG.canal}: ${err.message}`);
        process.exit(1);
    }
    console.log(`[aprobaciones] Conectado como ${c.user.tag}. Canal: #${canal.name}. Dueños: ${DUENOS.size}`);
    try {
        const r = await api('/estado');
        console.log(`[aprobaciones] Servidor del juego OK (dueños configurados allí: ${r.duenos})`);
    } catch (err) {
        console.error(`[aprobaciones] Todavía no llego al servidor del juego: ${err.message}`);
    }
    ciclo();
    setInterval(ciclo, CFG.cada);
});

process.on('unhandledRejection', (err) => console.error('[aprobaciones] error:', err?.message || err));

client.login(CFG.token);
