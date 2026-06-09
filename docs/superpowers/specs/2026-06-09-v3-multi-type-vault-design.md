# Caja Fuerte v3 — Bóveda multi-tipo (diseño)

Fecha: 2026-06-09
Estado: aprobado por el usuario

## Objetivo

Convertir Caja Fuerte de un gestor de enlaces cifrados en una mini-bóveda
personal: **enlaces, notas seguras y contraseñas**, con mejoras de UX
(etiquetas reales, filtros por tipo, tema claro/oscuro) y de seguridad de
pulido (auto-limpieza de portapapeles, medidor de fortaleza, generador de
contraseñas). Cero permisos nuevos, cero dependencias nuevas, `vault/crypto.js`
intacto.

## 1. Modelo de datos — esquema v3 de IndexedDB

`DB_VERSION` 2 → 3. Migración con cursor (mismo patrón que v1→v2):

- Estampar `type: 'link'` en todo registro sin `type`.
- Campos nuevos a `null` cuando falten.
- Migrar `tags` (array en texto plano, hoy siempre vacío) → eliminar el campo
  plano; las etiquetas pasan al campo cifrado `encryptedTags`.

Forma del registro v3:

```
{
  id,                  // numérico autoIncrement (sin cambio)
  type,                // 'link' | 'note' | 'password'  (PLAINTEXT, necesario
                       //  para filtrar sin descifrar; no revela contenido)
  encryptedUrl,        // links: URL; passwords: URL del sitio (opcional); notes: null
  encryptedTitle,      // todos los tipos: nombre visible
  encryptedBody,       // notes: contenido; passwords: el secreto; links: null
  encryptedUsername,   // passwords: usuario (opcional); resto: null
  encryptedTags,       // JSON array cifrado, p.ej. '["banco","personal"]'; null si vacío
  cipher,              // hint de cifrado visual (sin cambio, solo aplica a links)
  slot, expiresAt, maxOpens, openCount, unlockAt,  // política plaintext (sin cambio)
  createdAt, updatedAt
}
```

Decisión: `type` queda en texto plano deliberadamente (igual que la metadata de
política existente) para poder filtrar/contar sin descifrar. Se documenta en el
threat model. Las **etiquetas se cifran** porque sí describen contenido.

Reglas de validación por tipo (en `vault/index.js`):

- `link`: URL http(s) obligatoria (allowlist existente). `body`/`username` se ignoran.
- `note`: título o cuerpo obligatorio (al menos uno no vacío). Sin URL.
- `password`: título y secreto (`body`) obligatorios; `username` y `url`
  opcionales (URL validada con la misma allowlist si se da).

La política (expiresAt/maxOpens/unlockAt) y los slots real/decoy aplican igual
a los tres tipos sin cambios. El stub `lockedStub` gana el campo `type`.

## 2. API de la bóveda y service worker

- `addLink/updateLink/getLinks` → `addEntry/updateEntry/getEntries`
  (generalizados por tipo). El service worker conserva las acciones antiguas
  como alias de las nuevas.
- `openLink(id)` solo abre entradas `type === 'link'` (las demás lanzan error).
- Búsqueda (`getEntries(query)`): matchea url, title, tags, username y body de
  notas. **El secreto de una contraseña nunca se matchea** (evita que teclear
  letras en el buscador confirme prefijos del secreto).
- Backup `CFB1`: payload `v: 2` con los campos nuevos; `importVault` sigue
  aceptando payloads `v: 1` (entradas legacy = links).
- Share `CF1`: el payload gana `type` (+ body/username cuando aplique). El
  import del receptor crea la entrada del tipo correcto; tokens viejos sin
  `type` se tratan como links.

## 3. UI

- **Chips de filtro por tipo** (Todos / Enlaces / Notas / Claves) bajo el
  buscador; **fila de etiquetas** clicable derivada de las entradas
  descifradas (filtro combinable con el de tipo y el buscador).
- **Formulario añadir/editar con selector de tipo**; campos según tipo.
  Para contraseñas: campo secreto con revelar/ocultar y **generador**
  (longitud 8–64, por defecto 20; alfabeto con símbolos opcionales;
  `crypto.getRandomValues`). Para notas: textarea.
- **Lista**: icono por tipo; las contraseñas se muestran como `••••••`
  siempre (nunca el secreto en la lista). Acciones por fila según tipo:
  links = abrir/copiar URL; passwords = copiar usuario / copiar secreto;
  notes = ver/copiar cuerpo.
- **Auto-limpieza de portapapeles**: tras copiar un secreto (contraseña o
  cuerpo de nota marcado), el popup limpia el portapapeles a los 30 s si
  sigue abierto. Limitación documentada honestamente: si el popup se cierra
  antes, no puede limpiar (sin permisos nuevos no hay alternativa).
- **Tema claro/oscuro/auto**: `vault.css` reorganizado en dos paletas bajo
  `[data-theme="light"|"dark"]` + auto vía `prefers-color-scheme`.
  Conmutador en el menú overflow; preferencia en `chrome.storage.local`
  (clave `themePref`, no sensible).
- **Medidor de fortaleza** en onboarding (contraseña maestra) y diálogo de
  señuelo: heurística local (longitud + clases de caracteres + penalización
  por patrones/secuencias y lista corta de contraseñas comunes embebida).
  Sin dependencias. Solo informativo, no bloquea (el mínimo sigue siendo 8).

## 4. Lo que NO cambia

- `vault/crypto.js` (módulo auditado) y `ui/qrcode.js` (vendored).
- Modelo de slots real/decoy, aislamiento por slot, unlock con uniformidad
  de timing, sentinel.
- Permisos del manifest (`storage`, `clipboardWrite`, `activeTab`).
- Onboarding salvo añadir el medidor.
- Afirmaciones honestas: el threat model se amplía para los nuevos tipos
  (mismo lenguaje; `type` plaintext divulgado igual que la metadata de
  política).

## 5. i18n, tests y empaquetado

- ~35 claves i18n nuevas, en paridad en los 7 locales (en, es, de, fr,
  pt_BR, ru, ja).
- `test-e2e.mjs` (Chrome/Playwright) extendido: crear nota, crear contraseña
  con generador, revelar/copiar, filtros por tipo, etiquetas, tema,
  migración implícita. `test-e2e-firefox.mjs` extendido con nota +
  contraseña. `test-backup.mjs` cubre backup v2 + import de v1.
  `test-security-fixes.mjs` cubre aislamiento de slots para los nuevos tipos.
- `web-ext lint` debe mantenerse 0/0/0; `npm run build` reconstruye
  `dist/`, `dist-firefox/` y ambos zips.
- README, CHANGES y listings de tienda actualizados (sin términos prohibidos).

## 6. Fases

1. **Núcleo**: esquema v3 + migración, validación por tipo, API
   generalizada + alias, backup v2 / share con type, tests de núcleo.
2. **UI multi-tipo**: formulario por tipo, generador, revelar/ocultar,
   filtros de tipo y etiquetas, acciones por fila, auto-limpieza de
   portapapeles.
3. **Pulido**: tema claro/oscuro/auto, medidor de fortaleza, i18n completa,
   E2E ambos navegadores, build + lint, docs y assets de tienda.

## Riesgos y mitigaciones

- **Migración v2→v3 sobre datos reales**: se replica el patrón ya probado de
  v1→v2 y se prueba con una BD pre-poblada en los tests de núcleo.
- **Tamaño de `ui/popup.js` (1520 líneas y creciendo)**: el código nuevo de
  formulario-por-tipo y generador se extrae a un módulo `ui/entryform.js`
  para no inflar más el archivo.
- **Compatibilidad de share/backup**: tests explícitos de round-trip con
  artefactos v1.
