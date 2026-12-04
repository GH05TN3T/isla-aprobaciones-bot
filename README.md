# ISLA BRAVA · Bot de aprobaciones

Bot de Discord para el servidor FiveM **ISLA BRAVA RP**. Cuando un staff da **dinero, coins, armas, carros u objetos VIP**, el servidor no lo entrega al momento: lo guarda como pendiente y este bot lo publica en un canal privado con los botones **✅ Aprobar** y **❌ Rechazar**. Solo los dueños configurados pueden pulsarlos. Si lo aprueban, el servidor lo entrega solo (si el jugador está desconectado, cuando entre).

```
Staff da algo VIP ──► servidor FiveM (isla_aprobaciones) ──► API firmada ──► este bot ──► canal de Discord
                                    ▲                                                        │
                                    └──────────── entrega lo aprobado ◄── Aprobar/Rechazar ──┘
```

El bot **no se conecta a la base de datos**. Habla con la API del recurso `isla_aprobaciones` por el puerto del juego, y cada petición va firmada con una clave secreta (HMAC-SHA256). Por eso se puede alojar en cualquier sitio.

## Requisitos

- Node.js 18 o más nuevo.
- El recurso `isla_aprobaciones` arrancado en el servidor FiveM, con esto en `server.cfg`:
  ```
  set isla_aprobaciones_secreto "UNA_CLAVE_LARGA_DE_64_CARACTERES"
  set isla_aprobaciones_duenos "ID_DUENO_1,ID_DUENO_2"
  ```
- Que el hosting del bot pueda llegar al puerto del servidor FiveM (ver *Firewall*).

## 1. Crear el bot en Discord

1. https://discord.com/developers/applications → **New Application**.
2. **Bot** → **Reset Token** → copia el token. No hace falta activar ningún *Privileged Gateway Intent*.
3. **OAuth2 → URL Generator**: marca `bot` y los permisos `View Channels`, `Send Messages`, `Embed Links` y `Read Message History`. Abre la URL e invita al bot.
4. Crea un canal privado (por ejemplo `#aprobaciones`) que solo vean los dueños y el bot.
5. Activa el Modo desarrollador en Discord (Ajustes → Avanzado) y copia con clic derecho el **ID del canal** y los **IDs de los dueños**.

## 2. Variables

| Variable | Qué poner |
|---|---|
| `DISCORD_TOKEN` | Token del bot |
| `CANAL_ID` | ID del canal de aprobaciones |
| `DUENOS` | IDs de Discord de los dueños, separados por coma |
| `API_URL` | `http://IP_DEL_VPS:PUERTO/isla_aprobaciones` |
| `API_SECRETO` | La misma clave que `isla_aprobaciones_secreto` del `server.cfg` |
| `MENCIONAR_DUENOS` | `true` para que cada solicitud mencione a los dueños (opcional) |
| `REVISAR_SEGUNDOS` | Cada cuánto revisa si hay solicitudes nuevas (opcional, 5) |
| `ZONA_HORARIA` | Para las fechas (opcional, `America/Santo_Domingo`) |
| `UTC_OFFSET` | Horas respecto a UTC si el hosting no reconoce la zona (opcional, `-4`) |

También se pueden poner en un `config.json` (ver `config.example.json`). **`config.json` y `.env` están en `.gitignore`: nunca los subas a GitHub.**

## 3. Alojarlo en Veltramon (desde GitHub)

1. Sube este repositorio a GitHub (mejor **privado**).
2. En Veltramon crea un servidor de tipo **Node.js** (bot de Discord).
3. En la configuración de inicio (*Startup*):
   - Repositorio Git: la URL de tu repo de GitHub, rama `main`. Si el repo es privado, pon tu usuario de GitHub y un *token de acceso personal* con permiso de lectura.
   - Archivo principal: `index.js`.
   - Paquetes / instalación: que ejecute `npm install`.
4. Rellena las variables de la tabla de arriba.
5. Arranca. En la consola debe salir:
   ```
   [aprobaciones] Conectado como ISLA Aprobaciones#1234. Canal: #aprobaciones. Dueños: 3
   [aprobaciones] Servidor del juego OK (dueños configurados allí: 3)
   ```
6. Para actualizar el bot: sube los cambios a GitHub y reinicia el servidor en Veltramon (con auto-update activado, se descargan al arrancar).

## Firewall

El servidor FiveM tiene que aceptar conexiones TCP al puerto del juego **desde la IP del hosting del bot**. Si el puerto solo admite las IPs de un proxy o de Cloudflare, añade la IP de Veltramon a esa regla (solo esa IP).

## Probarlo en tu PC

```
npm install
copy config.example.json config.json   (y rellénalo)
npm start
```

## Seguridad

- Sin la clave correcta (o con más de 2 minutos de diferencia de hora), la API no hace nada y apunta la IP. Tras 20 fallos, esa IP queda bloqueada 10 minutos.
- Aunque el bot ya lo comprueba, el servidor vuelve a verificar que quien aprueba está en `isla_aprobaciones_duenos`.
- Una solicitud solo se puede decidir una vez. El servidor la marca antes de entregarla, así que nunca se entrega dos veces.
- Si se filtra la clave o el token: cambia `isla_aprobaciones_secreto` en el `server.cfg` (y en el bot), y regenera el token en Discord.
