# FlowFixer

Pego un error y me devuelve una ruta para depurarlo: qué significa, por dónde empezar y un prompt listo para pedir ayuda.

No es un motor de diagnóstico. Compara el texto con una tabla de 12 errores comunes (`src/patterns.json`) y si el error no está en la tabla lo dice claro: "sin coincidencias exactas". Nada de porcentajes de confianza, eso era inventado.

Lo que sí hace bien es armar el prompt: junta el error, el contexto, la causa probable y los pasos, para pegarlo donde sea que pidas ayuda sin tener que explicar todo de nuevo.

## Run

```bash
npm run serve
```

Then visit:

```text
http://127.0.0.1:5308
```

La tabla de errores se carga con `fetch`, así que conviene abrirlo con el servidor. Si abres `index.html` directo, la app sigue funcionando con dos patrones básicos.

## Añadir un error a la tabla

Edita `src/patterns.json`: copia un bloque, ponle un `key` corto, escribe `title`, `cause` y `fix` con tus palabras, y en `commands` solo comandos que sirvan para ese error concreto. Los `tests` son expresiones regulares (sin `/.../` ni banderas, se compilan sin distinguir mayúsculas).

## Tests

```bash
npm test
```

## Author

Alfredo Ramos Olivan
