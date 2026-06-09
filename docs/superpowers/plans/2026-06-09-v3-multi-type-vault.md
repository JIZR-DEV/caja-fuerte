# Caja Fuerte v3 — Bóveda multi-tipo: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convertir el gestor de enlaces cifrados en una bóveda multi-tipo (enlaces, notas, contraseñas) con etiquetas cifradas, filtros, tema claro/oscuro, generador de contraseñas, medidor de fortaleza y auto-limpieza de portapapeles.

**Architecture:** Esquema IndexedDB v3 con campo plaintext `type` y campos cifrados nuevos (`encryptedBody`, `encryptedUsername`, `encryptedTags`); API de bóveda generalizada (`addEntry/updateEntry/getEntries`) con alias retrocompatibles en el service worker; UI con selector de tipo, chips de filtro y theming por `data-theme`. `vault/crypto.js` no se toca.

**Tech Stack:** Vanilla JS (ES modules), Web Crypto API, IndexedDB, chrome.* MV3, Playwright (E2E Chrome), Selenium (E2E Firefox), web-ext lint.

**Spec:** `docs/superpowers/specs/2026-06-09-v3-multi-type-vault-design.md`

---

## Fase 1 — Núcleo multi-tipo

### Task 1: Esquema v3 en `vault/storage.js`

**Files:** Modify `vault/storage.js`

- [ ] `DB_VERSION` 2 → 3.
- [ ] En `onupgradeneeded`, bloque `if (oldVersion < 3)`: cursor sobre `links` que estampa `type: 'link'`, `encryptedBody: null`, `encryptedUsername: null`, `encryptedTags: null` cuando falten, y elimina el campo plano `tags` (`delete record.tags`).
- [ ] `addLink()` (capa storage): persistir los campos nuevos (`type` con default `'link'`, `encryptedBody/encryptedUsername/encryptedTags` con default `null`); eliminar `tags` del shape persistido.
- [ ] Commit: `feat(storage): esquema v3 con type y campos cifrados nuevos`

### Task 2: API generalizada en `vault/index.js`

**Files:** Modify `vault/index.js`

- [ ] `decryptRecord`: añadir `type` (default `'link'`), descifrar `body`, `username`, `tags` (JSON array desde `encryptedTags`, `[]` si null). `lockedStub`: añadir `type`.
- [ ] Nueva validación `validateEntry(type, data)`:
  - `link`: `assertAllowedUrl(url)` obligatoria.
  - `note`: título o cuerpo no vacío.
  - `password`: título y `body` (secreto) no vacíos; `url` opcional pero validada si se da.
- [ ] `addLink` → `addEntry(entryData)` (acepta `{type, url, title, body, username, tags, cipher, expiresAt, maxOpens, unlockAt}`); cifra body/username/tags cuando aplique. Exportar también `addLink = addEntry` (alias).
- [ ] `updateLink` → `updateEntry(id, updates)` con los campos nuevos (no permite cambiar `type`). Alias `updateLink`.
- [ ] `getLinks` → `getEntries(query)`; búsqueda matchea url/title/tags/username y body solo si `type === 'note'` (nunca el secreto de una contraseña). Alias `getLinks`.
- [ ] `openLink`: rechazar `type !== 'link'` con error `Not a link`.
- [ ] `seedDecoyLinks`: estampar `type: 'link'`, campos nuevos null.
- [ ] Commit: `feat(vault): API multi-tipo addEntry/updateEntry/getEntries con validación por tipo`

### Task 3: Backup v2 + share con type

**Files:** Modify `vault/index.js`, `vault/backup.js`, `ui/shareui.js`

- [ ] `exportVault`: payload `{v: 2, ...}` incluyendo `type, body, username, tags` por entrada.
- [ ] `parseBackup`: aceptar `payload.v === 1 || payload.v === 2`.
- [ ] `importVault`: entradas v1 (sin type) → `type:'link'`; validar por tipo con `validateEntry`; los inválidos cuentan como `skipped`.
- [ ] Share: el payload CF1 gana `type` (+ `body`/`username` si aplica); `parseShareToken` sin cambios de formato (payload v sigue en 1, solo campos extra). Import en `ui/shareui.js` crea la entrada del tipo correcto; tokens sin `type` → link.
- [ ] Commit: `feat(backup,share): payload v2 multi-tipo con import retrocompatible`

### Task 4: Service worker — acciones nuevas + alias

**Files:** Modify `background/service-worker.js`

- [ ] Importar/exponer `addEntry`, `updateEntry`, `getEntries` y mapear las acciones `addEntry/updateEntry/getEntries`; las acciones `addLink/updateLink/getLinks` quedan como alias del mismo handler. `getState` devuelve `entries` (y mantiene `links` apuntando al mismo array).
- [ ] Commit: `feat(sw): acciones multi-tipo con alias retrocompatibles`

## Fase 2 — UI multi-tipo

### Task 5: Formulario por tipo + generador (`ui/entryform.js`)

**Files:** Create `ui/entryform.js`; Modify `ui/popup.html`, `ui/popup.js`, `ui/vault.css`

- [ ] `popup.html`: en el modal añadir selector de tipo (3 botones segmentados `data-type="link|note|password"`), campos: textarea `entry-body` (notas), inputs `entry-username`/`entry-secret` + botón revelar + botón generar (contraseñas), input `entry-tags` (todas), con `data-i18n`.
- [ ] `ui/entryform.js`: exporta `setFormType(type)` (muestra/oculta campos), `readForm()` → entryData, `fillForm(entry)`, `generatePassword({length, symbols})` con `crypto.getRandomValues` + rejection sampling, `parseTags(str)` / `formatTags(arr)`.
- [ ] `popup.js`: usar entryform en `handleSaveLink`/`openEditModal`; guardar vía acción `addEntry`/`updateEntry`.
- [ ] CSS para segmented control, textarea, fila de secreto.
- [ ] Commit: `feat(ui): formulario multi-tipo con generador de contraseñas`

### Task 6: Lista por tipo + acciones por fila + auto-limpieza de portapapeles

**Files:** Modify `ui/popup.js`, `ui/popup.html`, `ui/vault.css`

- [ ] Render: icono por tipo (SVG inline); contraseñas muestran `••••••••` como subtítulo (nunca el secreto); notas muestran primera línea del cuerpo truncada.
- [ ] Acciones por fila/context menu según tipo: link = abrir/copiar URL; password = copiar usuario/copiar contraseña; note = copiar nota. `openLink` solo para links (doble clic/Enter en nota/contraseña = copiar).
- [ ] `copySecret(text)`: copia y programa `setTimeout` 30 s que sobrescribe el portapapeles (`navigator.clipboard.writeText('')`) si el popup sigue abierto; toast «copiado, se limpiará en 30 s». Solo para secretos (contraseña/nota), no para URLs.
- [ ] Commit: `feat(ui): lista y acciones por tipo + auto-limpieza de portapapeles`

### Task 7: Filtros de tipo y etiquetas

**Files:** Modify `ui/popup.js`, `ui/popup.html`, `ui/vault.css`

- [ ] Chips de tipo (Todos/Enlaces/Notas/Claves) bajo el buscador; estado `activeTypeFilter`.
- [ ] Fila de etiquetas: derivada de las entradas descifradas (unión de tags, orden alfabético); clic = toggle filtro `activeTag`. Filtros componen con la búsqueda (se aplican client-side sobre el resultado de `getEntries(query)`).
- [ ] Estado vacío contextual («No hay notas» etc.).
- [ ] Commit: `feat(ui): filtros por tipo y etiquetas`

## Fase 3 — Pulido

### Task 8: Tema claro/oscuro/auto

**Files:** Modify `ui/vault.css`, `ui/popup.html`, `ui/popup.js`

- [ ] `vault.css`: variables actuales = paleta dark bajo `:root` y `[data-theme="dark"]`; paleta light bajo `[data-theme="light"]`; `@media (prefers-color-scheme: light)` aplica light cuando `data-theme="auto"`/ausente.
- [ ] Item de menú «Tema» que cicla auto → claro → oscuro; persistir `themePref` en `chrome.storage.local`; aplicar al cargar antes del primer render (script inline no permitido por CSP de MV3 → leer al inicio de popup.js, aceptando un flash mínimo, y fijar `data-theme` en `<html>`).
- [ ] Commit: `feat(ui): tema claro/oscuro/auto persistente`

### Task 9: Medidor de fortaleza (`ui/strength.js`)

**Files:** Create `ui/strength.js`; Modify `ui/onboarding.js`, `ui/popup.html` (decoy), `ui/popup.js`, `ui/vault.css`

- [ ] `estimateStrength(pw)` → `{score: 0..4, label}`: entropía por clases de caracteres y longitud, penalización por secuencias/repeticiones y lista embebida (~50 contraseñas comunes). Barra de 4 segmentos + etiqueta i18n. No bloquea (mínimo sigue 8).
- [ ] Integrar en onboarding (contraseña maestra) y diálogo decoy.
- [ ] Commit: `feat(ui): medidor de fortaleza local`

### Task 10: i18n — 7 locales

**Files:** Modify `_locales/{en,es,de,fr,pt_BR,ru,ja}/messages.json`, `ui/popup.html`, `ui/onboarding.js`

- [ ] Claves nuevas (~35): tipos (`typeAll/typeLinks/typeNotes/typePasswords`), formulario (`labelType/labelBody/labelUsername/labelSecret/labelTags/tagsHint/btnGenerate/btnReveal/btnHide`), acciones (`ctxCopyUser/ctxCopyPass/ctxCopyNote/copiedAutoClear`), tema (`menuTheme/themeAuto/themeLight/themeDark`), fortaleza (`strengthLabel/strength0..4`), vacíos contextuales, validación (`errNoteEmpty/errSecretRequired/errNotALink`). **en** define todo; resto en paridad.
- [ ] Verificación: script rápido que compara las claves de cada locale contra en.
- [ ] Commit: `feat(i18n): claves v3 en 7 locales`

### Task 11: Tests, build, lint, docs

**Files:** Modify `test-e2e.mjs`, `test-e2e-firefox.mjs`, `test-backup.mjs`, `README.md`, `CHANGES.md`, `manifest.json`, `manifest.firefox.json` (version 3.0.0), `store-assets/*`

- [ ] E2E Chrome: crear nota → aparece con icono y cuerpo truncado; crear contraseña con generador → lista muestra máscara, copiar secreto funciona; filtros por tipo y etiqueta; tema claro aplica variables; backup round-trip multi-tipo; los flujos v2 existentes siguen verdes.
- [ ] E2E Firefox: añadir nota + contraseña al flujo existente.
- [ ] `npm run build`; `npx web-ext lint --source-dir dist-firefox` → 0/0/0.
- [ ] README (features, modelo de datos, threat model ampliado a `type` plaintext), CHANGES v3, listings actualizados sin términos prohibidos.
- [ ] Commit final + tag `v3.0.0`.

## Riesgos

- Migración v2→v3: replicar exactamente el patrón cursor de v1→v2; probar manualmente con un perfil con datos v2 si es posible.
- `popup.js` grande: el código nuevo de formulario va a `ui/entryform.js`, el medidor a `ui/strength.js`.
- Tests E2E frágiles ante cambios de markup: actualizar selectores junto con el HTML en la misma tarea.
