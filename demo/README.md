# Demo del sistema en GitHub Pages

`index.html` es la exportación navegable de la infografía: panorama, diez agentes, reglas/policies/skills y frontera v1/v2. Es una demo documental; no ejecuta el runtime, no lee tickets reales y no llama a modelos. Conserva la revisión funcional del 2026-12-08.

## Verla localmente

Abrir `index.html` en un navegador, o desde la raíz del repositorio:

```bash
python3 -m http.server 8080 --bind 127.0.0.1 --directory demo
```

Si el puerto está ocupado, elegir otro o usar `0` para asignar uno libre. La página incluye su contenido y estilos; el wrapper exportado puede cargar utilidades visuales opcionales desde CDN.

## Publicarla desde GitHub

1. Subir `demo/index.html`, `demo/.nojekyll` y `.github/workflows/demo-pages.yml` a `embrana/AutomateIA` en `main` o `codex/manual-jira-opsx-workflow-test`.
2. En **Settings → Pages → Build and deployment → Source**, seleccionar **GitHub Actions**.
3. Ejecutar el workflow **Publish system demo to GitHub Pages**, o dejar que se ejecute al subir cambios de esos archivos en las ramas indicadas. Para dispararlo manualmente desde Actions, el workflow debe existir en la rama predeterminada. Si el entorno github-pages restringe ramas, permitir también la rama utilizada para esta publicación.

El workflow sube únicamente el HTML y `.nojekyll`; no publica los logs, fuentes ni evidencia del runtime como sitio. No necesita Node, npm, bases de datos ni credenciales IA. La primera activación requiere permisos de administración/mantenimiento del repositorio y una sesión autenticada.

Demo publicada: [https://embrana.github.io/AutomateIA/](https://embrana.github.io/AutomateIA/).

Pages está configurado con GitHub Actions. El [despliegue inicial](https://github.com/embrana/AutomateIA/actions/runs/48693177123) terminó en Success sobre `main`, commit `acbc155`. Se verificó la carga de la página pública y la navegación al detalle de PlanningAgent. El HTML mantiene la revisión funcional del 2026-12-08; la publicación no cambia esa fecha.

La demo es un snapshot del desarrollo de `codex/manual-jira-opsx-workflow-test`. Publicarla en `main` no integra allí los cambios del runtime de esa rama ni los cambios locales pendientes. El workflow de Pages finalizó correctamente; eso no certifica los workflows generales de CI del repositorio.

## Actualizaciones

El origen editable es `docs/agentic-runtime/infografia-sistema.html`, con datos en `infografia-agentes-data.json` y contratos en `SYSTEM-INFOGRAPHIC.md`. Esta exportación es un snapshot: si cambia la infografía, regenerar/revisar `demo/index.html` antes de publicar. GitHub Actions solo despliega el HTML ya exportado, no lo regenera.

Guía oficial: https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
