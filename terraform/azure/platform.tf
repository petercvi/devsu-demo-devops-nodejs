# -----------------------------------------------------------------------------
# Ingress controller: Traefik behind an Azure Load Balancer with a public
# DNS name (<dns_label>.<region>.cloudapp.azure.com), no domain purchase needed.
# -----------------------------------------------------------------------------
resource "helm_release" "traefik" {
  name             = "traefik"
  repository       = "https://traefik.github.io/charts"
  chart            = "traefik"
  version          = var.traefik_chart_version
  namespace        = "traefik"
  create_namespace = true
  wait             = true
  timeout          = 600

  values = [yamlencode({
    deployment          = { replicas = 2 }
    podDisruptionBudget = { enabled = true, minAvailable = 1 }
    service = {
      annotations = {
        "service.beta.kubernetes.io/azure-dns-label-name"                          = var.dns_label
        "service.beta.kubernetes.io/azure-load-balancer-health-probe-request-path" = "/ping"
      }
      spec = {
        type                  = "LoadBalancer"
        externalTrafficPolicy = "Local" # keeps the client source IP
      }
    }
    ingressClass = { enabled = true, isDefaultClass = true, name = "traefik" }
    providers = {
      kubernetesIngress = { enabled = true, publishedService = { enabled = true } }
      kubernetesCRD     = { enabled = true }
    }
    ports = {
      # Every HTTP request is redirected to HTTPS. Let's Encrypt HTTP-01
      # validation follows the redirect, so certificates still get issued.
      web = {
        # Let's Encrypt HTTP-01 challenges are answered over plain HTTP
        # instead of being redirected.
        allowACMEByPass = true
        http = {
          redirections = {
            entryPoint = { to = "websecure", scheme = "https", permanent = true }
          }
        }
      }
    }
    resources = {
      requests = { cpu = "100m", memory = "128Mi" }
      limits   = { memory = "256Mi" }
    }
  })]

  depends_on = [azurerm_kubernetes_cluster.this]
}

# -----------------------------------------------------------------------------
# cert-manager: issues and renews Let's Encrypt certificates for the Ingress.
# -----------------------------------------------------------------------------
resource "helm_release" "cert_manager" {
  name             = "cert-manager"
  repository       = "https://charts.jetstack.io"
  chart            = "cert-manager"
  version          = var.cert_manager_chart_version
  namespace        = "cert-manager"
  create_namespace = true
  wait             = true
  timeout          = 600

  values = [yamlencode({
    crds = { enabled = true }
  })]

  depends_on = [azurerm_kubernetes_cluster.this]
}

data "kubernetes_service" "traefik" {
  metadata {
    name      = "traefik"
    namespace = helm_release.traefik.namespace
  }
  depends_on = [helm_release.traefik]
}
