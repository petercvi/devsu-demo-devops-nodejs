# Demo DevOps Node.js — Prueba técnica DevOps

API REST de usuarios (Node.js + Express + Sequelize) dockerizada, con pipeline CI/CD en
GitHub Actions y despliegue en Kubernetes.

| Entregable | Dónde |
|---|---|
| Imagen Docker | [`Dockerfile`](Dockerfile) |
| Pipeline como código | [`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml) |
| Manifiestos Kubernetes | [`k8s/`](k8s/) (kustomize: `base` + overlays `local`, `azure` y `production`) |
| Infraestructura como código | [`terraform/azure/`](terraform/azure/): AKS + Traefik + cert-manager. Salidas en [`docs/evidence/`](docs/evidence/) |
| **Endpoint público (HTTPS)** | https://demo-devops-petercvi.chilecentral.cloudapp.azure.com/api/users |
| Resultado de las ejecuciones | [GitHub Actions](https://github.com/petercvi/devsu-demo-devops-nodejs/actions) (resumen de cada job con cobertura y estado del clúster) |
| Imagen publicada | [`ghcr.io/petercvi/demo-devops-nodejs`](https://github.com/petercvi/devsu-demo-devops-nodejs/pkgs/container/demo-devops-nodejs) |

---

## Índice

1. [Arquitectura](#1-arquitectura)
2. [Cambios realizados a la aplicación](#2-cambios-realizados-a-la-aplicación)
3. [Imagen Docker](#3-imagen-docker)
4. [Pipeline CI/CD](#4-pipeline-cicd)
5. [Kubernetes](#5-kubernetes)
6. [Infraestructura en Azure con Terraform (puntos extra)](#6-infraestructura-en-azure-con-terraform-puntos-extra)
7. [Cómo ejecutarlo](#7-cómo-ejecutarlo)
8. [Consideraciones para producción](#8-consideraciones-para-producción)
9. [Requerimientos no cumplidos o parciales](#9-requerimientos-no-cumplidos-o-parciales)
10. [API](#10-api)

---

## 1. Arquitectura

### Vista general

```mermaid
flowchart LR
    dev([Desarrollador]) -->|git push| gh[(GitHub repo)]
    gh --> gha[GitHub Actions<br/>CI/CD]
    gha -->|docker push| ghcr[(GHCR<br/>registry)]
    gha -->|kubectl apply -k| k8s

    subgraph k8s [Clúster Kubernetes]
        direction LR
        ing[Ingress<br/>Traefik] --> svc[Service<br/>ClusterIP]
        svc --> p1[Pod API #1]
        svc --> p2[Pod API #2]
        svc -.->|HPA hasta 6| pn[Pod API #n]
        p1 --> pg[(PostgreSQL<br/>StatefulSet + PVC)]
        p2 --> pg
        pn -.-> pg
    end

    user([Cliente]) -->|HTTP/HTTPS| ing
    ghcr -.->|pull| p1
```

### Recursos dentro del namespace `demo-devops`

```mermaid
flowchart TB
    subgraph ns [Namespace demo-devops · Pod Security: restricted]
        ingress[Ingress demo-devops-api]
        svc[Service demo-devops-api :80]
        deploy[Deployment demo-devops-api<br/>2 réplicas · RollingUpdate]
        hpa[HPA 2→6<br/>CPU 70% / Mem 80%]
        pdb[PodDisruptionBudget<br/>minAvailable 1]
        cm[ConfigMap<br/>demo-devops-config]
        sec[Secret<br/>demo-devops-db]
        sa[ServiceAccount<br/>sin token]
        np[NetworkPolicies<br/>deny-all + allow]
        pgsvc[Service postgres headless]
        sts[StatefulSet postgres]
        pvc[(PVC data 1Gi)]

        ingress --> svc --> deploy
        hpa -.escala.-> deploy
        pdb -.protege.-> deploy
        cm -.envFrom.-> deploy
        sec -.secretKeyRef.-> deploy
        sa -.-> deploy
        deploy --> pgsvc --> sts --> pvc
        cm -.-> sts
        sec -.-> sts
    end
```

### Flujo de una petición y tráfico permitido (NetworkPolicy)

```mermaid
sequenceDiagram
    participant C as Cliente
    participant T as Traefik (ns traefik)
    participant A as Pod API (ns demo-devops)
    participant P as PostgreSQL
    C->>T: GET /api/users (Host: demo-devops.localtest.me)
    Note over T,A: permitido solo desde el namespace traefik, puerto 8000
    T->>A: proxy al Service
    Note over A,P: permitido solo desde pods API, puerto 5432
    A->>P: SELECT * FROM users
    P-->>A: filas
    A-->>T: 200 JSON
    T-->>C: 200 JSON
```

---

## 2. Cambios realizados a la aplicación

Se eligió la aplicación **Node.js**. Al prepararla para un entorno productivo se encontraron
problemas que impedían ejecutarla de forma correcta en contenedores con varias réplicas:

| Problema en el código original | Impacto | Solución |
|---|---|---|
| `PORT = 8000` fijo en el código | No configurable por entorno | Variable `PORT` ([`shared/config.js`](shared/config.js)) |
| `dotenv` en `devDependencies` pero usado en runtime | La app no arranca en una imagen con `npm ci --omit=dev` | Movido a `dependencies` |
| SQLite configurado con `host` en lugar de `storage` | Sequelize lo ignora y usa memoria: los datos se pierden | Se usa `storage` |
| `sequelize.sync({ force: true })` en cada arranque | **Borra todas las tablas** en cada reinicio o rolling update | Opcional con `DATABASE_SYNC_FORCE` (por defecto `false`) |
| SQLite con 2+ réplicas | Cada pod tendría su propia base de datos y datos distintos | Soporte PostgreSQL (`DATABASE_DIALECT=postgres`); SQLite queda para desarrollo y tests |
| Sin health checks | Kubernetes no puede saber si el pod está vivo o listo | `GET /health` (liveness) y `GET /ready` (readiness, valida la DB) |
| Si la DB no está lista al arrancar, el proceso termina | `CrashLoopBackOff` con esperas crecientes | Reintentos de conexión configurables |
| Sin manejo de `SIGTERM` | Peticiones cortadas durante despliegues | Apagado ordenado: cierra el servidor HTTP y luego el pool de DB |
| `User.create(req.body)` | Asignación masiva (se puede enviar `id`) | Solo se guardan `dni` y `name` |
| Dos altas simultáneas del mismo DNI | Error 500 por violación del índice único | Se captura `UniqueConstraintError` → 400 |
| JSON malformado / rutas inexistentes | Respuesta HTML de Express | Respuestas JSON 400 / 404 / 413 |
| Dependencias con CVEs (express 4.18, sqlite3 5) | Vulnerabilidades conocidas | Actualizadas; `npm audit --omit=dev` → **0 vulnerabilidades** |
| App y servidor en el mismo módulo | Los tests levantaban el puerto real | `app.js` (Express) separado de `index.js` (arranque) |

**Pruebas**: se pasó de 3 tests con mocks a **25 tests** de integración sobre SQLite en memoria
(`tests/`), incluyendo errores 400/404/413/500, health checks con la DB caída y la configuración.
Cobertura: ~97 % de líneas y ~93 % de ramas, con umbral mínimo de 80 % que hace fallar el pipeline.

### Variables de entorno

| Variable | Defecto | Descripción |
|---|---|---|
| `PORT` | `8000` | Puerto HTTP |
| `DATABASE_DIALECT` | `sqlite` | `sqlite` o `postgres` |
| `DATABASE_NAME` | `./dev.sqlite` | Ruta del archivo (sqlite) o nombre de la base (postgres) |
| `DATABASE_HOST` / `DATABASE_PORT` | `localhost` / `5432` | Solo postgres |
| `DATABASE_USER` / `DATABASE_PASSWORD` | — | Credenciales (en Kubernetes vienen del Secret) |
| `DATABASE_SYNC_FORCE` | `false` | `true` recrea las tablas al iniciar (comportamiento original) |
| `DATABASE_LOGGING` | `false` | Log de SQL |
| `DATABASE_CONNECT_RETRIES` / `DATABASE_CONNECT_RETRY_DELAY_MS` | `30` / `2000` | Reintentos de conexión al arrancar (la DB puede iniciar después que la API) |
| `SHUTDOWN_TIMEOUT_MS` | `10000` | Tiempo máximo del apagado ordenado |

---

## 3. Imagen Docker

[`Dockerfile`](Dockerfile) multi-stage sobre `node:24-alpine` (Node 24 LTS, soporte hasta 2028):

| Práctica | Detalle |
|---|---|
| Multi-stage | La etapa `deps` instala solo dependencias de producción; jest/eslint/babel no llegan a la imagen |
| Usuario sin privilegios | `USER node` (uid 1000) |
| Superficie mínima | Se eliminan `npm`, `npx`, `corepack` y `yarn` de la imagen final; `apk upgrade` aplica parches del SO |
| Archivos de solo lectura | El código pertenece a root; el usuario solo puede escribir en `/app/data`. Funciona con `readOnlyRootFilesystem` |
| PID 1 correcto | `tini` reenvía `SIGTERM` y recoge procesos zombie |
| `HEALTHCHECK` | Script en Node puro ([`healthcheck.js`](healthcheck.js)), sin instalar curl ni wget |
| Variables de entorno | `NODE_ENV=production`, `PORT`, configuración de DB sobreescribible |
| Puerto | `EXPOSE 8000` |
| Trazabilidad | Labels OCI con versión y commit (`APP_VERSION`, `VCS_REF`) |
| Contexto pequeño | [`.dockerignore`](.dockerignore) excluye tests, k8s, `.env`, `node_modules`, etc. |
| Builds rápidos | Caché de BuildKit para npm y caché de GitHub Actions para las capas |

---

## 4. Pipeline CI/CD

Archivo: [`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml). Se ejecuta en cada push y
pull request a `main`. En los pull requests no se publica la imagen ni se despliega.

```mermaid
flowchart LR
    subgraph PR y push
        A[build-test<br/>npm ci · ESLint · npm audit<br/>Jest + cobertura ≥80%]
        B[codeql<br/>SAST]
        C[k8s-validate<br/>kustomize + kubeconform]
    end
    A --> D
    C --> D
    D[docker<br/>build · smoke test · Trivy · push GHCR]
    D -->|solo push a main| E[deploy<br/>kind 3 nodos · Traefik · metrics-server<br/>kubectl apply -k · smoke tests · rolling update sin caída]
    E -->|si kind pasó| F[deploy-aks<br/>Azure AKS · imagen por digest sha256<br/>smoke tests HTTPS públicos]
```

| Paso solicitado | Implementación |
|---|---|
| Code Build | `npm ci` con lockfile (build reproducible) y `docker build` |
| Unit Tests | Jest + Supertest (25 tests) |
| Static Code Analysis | ESLint (calidad) + **CodeQL** (seguridad, resultados en *Security → Code scanning*) |
| Code Coverage | Jest `--coverage` con umbral del 80 %; reporte lcov/cobertura como artefacto y tabla en el resumen del job |
| Docker build & push | Buildx → **GHCR** con tags `sha-<commit>` (inmutable, el que se despliega) y `latest` |
| Vulnerability scan (opcional) | `npm audit` de dependencias + **Trivy** sobre la imagen: reporte SARIF en GitHub Security y bloqueo si hay HIGH/CRITICAL con parche disponible. **Solo se publican imágenes escaneadas.** |
| Tests adicionales (opcional) | Smoke test del contenedor (healthcheck, API, usuario no-root), validación de manifiestos con kubeconform, smoke tests a través del Ingress y prueba de **rolling update sin caída** (120 peticiones durante el reinicio, todas deben responder 200) |
| Despliegue en Kubernetes | 1) Clúster **kind** efímero dentro del runner (1 control plane + 2 workers) con Traefik y metrics-server. 2) Si kind pasa, **Azure AKS** (creado con Terraform). En ambos, `kustomize edit set image` fija la imagen **por digest** (`ghcr.io/...@sha256:...`) y luego `kubectl apply -k` |

Otros detalles del pipeline:

- `concurrency` cancela ejecuciones obsoletas de la misma rama.
- Permisos mínimos del `GITHUB_TOKEN` por job.
- La contraseña de la base sale del secret de repositorio `DB_PASSWORD`; si no existe, se genera una aleatoria.
- **Despliegue por digest SHA-256**: Kubernetes ejecuta exactamente la imagen que se probó y escaneó con Trivy, aunque luego se mueva un tag.
- Si un despliegue falla, el pipeline publica el estado de pods, eventos y logs como anotaciones del job para diagnosticar sin acceso al clúster.
- **Dependabot** ([`.github/dependabot.yml`](.github/dependabot.yml)) actualiza npm, la imagen base y las Actions.

> **Por qué kind y luego AKS:** el clúster efímero kind valida cada cambio de punta a punta
> (Ingress, HPA, NetworkPolicy, Secrets, rolling update sin caída) sin tocar el entorno real. Solo
> si pasa se promueve el mismo digest a AKS, el entorno público.

---

## 5. Kubernetes

```
k8s/
├── base/                     # recursos comunes a todos los entornos
│   ├── namespace.yaml        # Pod Security Admission "restricted"
│   ├── serviceaccount.yaml
│   ├── configmap.yaml
│   ├── deployment.yaml
│   ├── service.yaml
│   ├── ingress.yaml
│   ├── hpa.yaml
│   ├── pdb.yaml
│   ├── networkpolicy.yaml
│   ├── postgres.yaml         # StatefulSet + Service headless
│   └── kustomization.yaml
├── overlays/
│   ├── local/                # kind / Docker Desktop: host demo-devops.localtest.me
│   ├── azure/                # AKS: host público + TLS con Issuer Let's Encrypt
│   └── production/           # TLS cert-manager + Let's Encrypt, redirect HTTPS, 3-10 réplicas, 20Gi
└── kind/                     # configuración del clúster local y valores de Traefik
```

| Recurso | Por qué |
|---|---|
| **Namespace** con Pod Security `restricted` | Aislamiento; el API server rechaza pods que corran como root o con privilegios |
| **ConfigMap** | Configuración no sensible, inyectada con `envFrom` |
| **Secret** `demo-devops-db` | Credenciales de la DB. **No se versiona**: lo crea el pipeline desde GitHub Secrets (ver §6 y §8) |
| **Deployment** (2 réplicas) | `maxUnavailable: 0` y `maxSurge: 1` (sin caída en despliegues); `topologySpreadConstraints` reparte réplicas entre nodos y zonas |
| Probes | `startupProbe` y `livenessProbe` → `/health`; `readinessProbe` → `/ready`. Si la DB cae, el pod sale del balanceo pero **no se reinicia** |
| `preStop: sleep 5` + `terminationGracePeriodSeconds` | Da tiempo a que el Ingress deje de enviar tráfico antes del `SIGTERM` |
| Resources | `requests` para el scheduling y el HPA, `limit` de memoria. Sin límite de CPU para evitar throttling |
| SecurityContext | No-root, `readOnlyRootFilesystem`, `drop: ALL` capabilities, seccomp `RuntimeDefault`, sin escalamiento de privilegios |
| **ServiceAccount** | Identidad propia sin token montado (la app no usa la API de Kubernetes) |
| **Service** ClusterIP | Balancea entre réplicas; solo se expone a través del Ingress |
| **Ingress** (Traefik) | Enruta `/api` y `/health` por host. En producción: TLS automático y redirección a HTTPS |
| **HPA** (autoscaling/v2) | **Escalamiento horizontal** de 2 a 6 réplicas por CPU (70 %) y memoria (80 %), con estabilización para evitar oscilaciones |
| **PodDisruptionBudget** | Al drenar un nodo o actualizar el clúster siempre queda al menos 1 réplica |
| **NetworkPolicy** | Todo el tráfico entrante se deniega por defecto. La API solo acepta tráfico desde el namespace del Ingress y PostgreSQL solo desde la API. En `azure`/`production` se permite además, solo desde Traefik, el pod temporal con el que cert-manager valida el certificado de Let's Encrypt |
| **StatefulSet PostgreSQL** + PVC | Base compartida por todas las réplicas, con almacenamiento persistente |

> **Por qué Traefik y no ingress-nginx:** el proyecto ingress-nginx fue retirado por Kubernetes
> en marzo de 2026 y ya no recibe parches de seguridad. Traefik implementa el recurso estándar
> `Ingress`, así que los manifiestos son portables. El siguiente paso natural es Gateway API.

---

## 6. Infraestructura en Azure con Terraform (puntos extra)

Carpeta [`terraform/azure/`](terraform/azure/). Crea el entorno público donde el pipeline despliega
la aplicación:

```mermaid
flowchart LR
    tf[Terraform] --> rg[Resource Group<br/>rg-demo-devops]
    rg --> aks[AKS 1.36 · plano de control Free<br/>2-3 nodos B2s_v2 autoescalables<br/>Azure CNI overlay + Cilium]
    tf --> h1[Helm: Traefik<br/>LoadBalancer + DNS público]
    tf --> h2[Helm: cert-manager]
    tf --> ns[Namespace demo-devops<br/>PSA restricted]
    tf --> sa[ServiceAccount del pipeline<br/>rol admin solo en el namespace]
    h1 --> ip((IP pública<br/>demo-devops-petercvi.chilecentral.cloudapp.azure.com))
    sa -.KUBE_CONFIG.-> gha[GitHub Actions]
```

| Recurso | Decisión |
|---|---|
| Región `chilecentral` | La suscripción Azure for Students solo permite 5 regiones; es la única de ellas que ofrece `Standard_B2s_v2` y la más cercana |
| AKS plano de control **Free**, 2 nodos (autoescalado hasta 3) | Cabe en la cuota de 6 vCPU de la suscripción. 2 nodos permiten repartir las 2 réplicas de la API |
| Azure CNI overlay + **Cilium** | Aplica las NetworkPolicies de la app |
| Actualizaciones automáticas de parches | `automatic_upgrade_channel = patch` y `node_os_upgrade_channel = NodeImage` |
| Traefik con `azure-dns-label-name` | Nombre DNS público gratuito, sin comprar dominio, y redirección HTTP → HTTPS (con `allowACMEByPass` para que Let's Encrypt pueda validar por HTTP) |
| cert-manager + `Issuer` Let's Encrypt | Certificado TLS válido, emitido y renovado automáticamente |
| ServiceAccount `github-actions-deployer` | El pipeline **solo** puede gestionar el namespace `demo-devops`, nunca el resto del clúster |

Evidencia de la ejecución: [`docs/evidence/terraform-apply.txt`](docs/evidence/terraform-apply.txt) y
[`docs/evidence/terraform-output.txt`](docs/evidence/terraform-output.txt).

```bash
cd terraform/azure
cp terraform.tfvars.example terraform.tfvars   # subscription_id, dns_label...
az login
terraform init
terraform plan -out tfplan
terraform apply tfplan
terraform output
# Credencial del pipeline (va directo al secreto, sin mostrarse):
terraform output -raw deployer_kubeconfig | gh secret set KUBE_CONFIG
# Al terminar la revisión:
terraform destroy
```

### Manejo de secretos (el repositorio es público)

| Qué | Cómo se protege |
|---|---|
| Contraseña de PostgreSQL | Aleatoria (`openssl rand`, 192 bits), guardada como secreto de GitHub `DB_PASSWORD`. PostgreSQL la almacena como hash **SCRAM-SHA-256** |
| Secretos de GitHub (`DB_PASSWORD`, `KUBE_CONFIG`) | Cifrados por GitHub (libsodium sealed box) y enmascarados en los logs |
| Secret de Kubernetes | Nunca se versiona (el YAML solo usaría base64): lo crea el pipeline. AKS cifra etcd en reposo |
| `KUBE_CONFIG` | Token de una ServiceAccount con permisos **solo** en el namespace de la app |
| Estado de Terraform / `terraform.tfvars` | Solo locales, excluidos en `.gitignore` (el estado contiene credenciales) |
| Imagen | Desplegada por digest `@sha256:`, el mismo artefacto que se escaneó |

---

## 7. Cómo ejecutarlo

### Local con Node (SQLite)

```bash
npm ci
cp .env.example .env
npm run lint
npm run test:coverage
npm start                       # http://localhost:8000/api/users
```

### Docker

```bash
docker build -t demo-devops-nodejs:local .
docker run -p 8000:8000 demo-devops-nodejs:local

# API + PostgreSQL (igual que en Kubernetes)
docker compose up --build
```

### Kubernetes local (kind + Docker Desktop)

Requisitos: Docker, `kubectl`, [`kind`](https://kind.sigs.k8s.io/), `helm`.

```bash
# 1. Clúster de 3 nodos con los puertos 80/443 mapeados
kind create cluster --config k8s/kind/kind-config.yaml

# 2. metrics-server (lo necesita el HPA) e Ingress Controller
kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml
kubectl -n kube-system patch deployment metrics-server --type=json \
  -p='[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]'
helm repo add traefik https://traefik.github.io/charts
helm upgrade --install traefik traefik/traefik --version 43.1.0 -n traefik --create-namespace \
  -f k8s/kind/traefik-values.yaml --wait

# 3. Imagen
docker build -t demo-devops-nodejs:local .
kind load docker-image demo-devops-nodejs:local --name demo-devops

# 4. Namespace y Secret (fuera de git)
kubectl apply -f k8s/base/namespace.yaml
kubectl -n demo-devops create secret generic demo-devops-db \
  --from-literal=DATABASE_USER=demo \
  --from-literal=DATABASE_PASSWORD="$(openssl rand -base64 24)"

# 5. Despliegue
cd k8s/overlays/local
kustomize edit set image demo-devops-nodejs=demo-devops-nodejs:local
kubectl apply -k .
kubectl -n demo-devops rollout status deploy/demo-devops-api

# 6. Probar
curl http://demo-devops.localtest.me/health
curl -X POST http://demo-devops.localtest.me/api/users \
  -H 'Content-Type: application/json' -d '{"dni":"0102030405","name":"Ana"}'
curl http://demo-devops.localtest.me/api/users
kubectl -n demo-devops get pods,hpa,ingress
```

`*.localtest.me` es un dominio público que siempre resuelve a `127.0.0.1`, por lo que no hace
falta editar el archivo hosts.

---

## 8. Consideraciones para producción

Lo implementado está preparado para producción. Estos son los puntos que cambiarían en un
entorno real, la mayoría ya preparados en `k8s/overlays/production`:

| Tema | Recomendación |
|---|---|
| **DNS** | Registro A/CNAME `api.<dominio>` apuntando al balanceador del Ingress Controller. Con ExternalDNS se crea automáticamente desde el Ingress |
| **Certificado TLS** | cert-manager + `ClusterIssuer` de Let's Encrypt (incluido en el overlay de producción) que emite y renueva el certificado; redirección HTTP→HTTPS con middleware de Traefik |
| **Base de datos** | Servicio administrado (Amazon RDS, Azure Database for PostgreSQL, Cloud SQL) con alta disponibilidad, backups y PITR. Solo cambian el ConfigMap y el Secret |
| **Secretos** | No versionar Secrets: usar External Secrets Operator (AWS Secrets Manager / Azure Key Vault) o Sealed Secrets. Activar el cifrado de Secrets en etcd |
| **Migraciones** | Reemplazar `sequelize.sync()` por migraciones versionadas ejecutadas en un `Job` (o hook de Argo CD) antes del rollout, para evitar que varias réplicas modifiquen el esquema a la vez |
| **Despliegue** | GitOps con Argo CD o Flux. Ambientes dev → staging → prod con aprobación manual (GitHub Environments) |
| **Cadena de suministro** | Ya se despliega por digest (`@sha256:`). Siguiente paso: firmar la imagen con cosign y generar SBOM |
| **Credenciales del pipeline** | Reemplazar el token de `KUBE_CONFIG` por OIDC (Workload Identity Federation), sin secretos de larga duración, y restringir el API server a rangos de IP autorizados |
| **Estado de Terraform** | Backend remoto en Azure Storage (cifrado, con bloqueo y versionado) en lugar del estado local |
| **Observabilidad** | Logs JSON hacia Loki/CloudWatch, métricas Prometheus (`/metrics`) y alertas, trazas con OpenTelemetry |
| **Seguridad perimetral** | WAF y rate limiting en el Ingress, cabeceras de seguridad (helmet) |
| **Escalado** | Cluster Autoscaler o Karpenter para nodos; HPA con métricas de peticiones por segundo |

---

## 9. Requerimientos no cumplidos o parciales

| Requerimiento | Estado | Motivo |
|---|---|---|
| URL pública del endpoint | Cumplido, temporal | Disponible mientras dure la revisión; luego se ejecuta `terraform destroy` para no consumir el crédito de la suscripción de estudiante |
| Dominio propio | Parcial | Se usa el DNS gratuito de Azure (`*.cloudapp.azure.com`) con certificado TLS válido de Let's Encrypt. Con un dominio propio solo cambia el host del Ingress más un registro CNAME |
| PostgreSQL en alta disponibilidad | Parcial | Una sola instancia en StatefulSet es suficiente para la prueba. En producción se usaría Azure Database for PostgreSQL o un operador (CloudNativePG) |
| Estado remoto de Terraform | Parcial | Estado local (fuera de git, contiene credenciales). En equipo se usaría el backend `azurerm` comentado en `versions.tf` |

---

## 10. API

| Método | Ruta | Respuestas |
|---|---|---|
| `GET` | `/api/users` | `200` lista de usuarios |
| `GET` | `/api/users/:id` | `200` usuario · `404` no existe · `400` id inválido |
| `POST` | `/api/users` | `201` creado · `400` validación, DNI duplicado o JSON inválido · `413` body > 100 KB |
| `GET` | `/health` | `200 {"status":"UP"}` (liveness) |
| `GET` | `/ready` | `200` si la DB responde · `503` si no (readiness) |

Ejemplo:

```bash
curl -X POST http://localhost:8000/api/users \
  -H 'Content-Type: application/json' \
  -d '{"dni": "0102030405", "name": "Ana"}'
# {"id":1,"dni":"0102030405","name":"Ana"}
```

---

Aplicación base: Copyright © 2023 Devsu. All rights reserved.
