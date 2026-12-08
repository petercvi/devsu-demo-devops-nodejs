# -----------------------------------------------------------------------------
# Application namespace and a least-privilege identity for the CI/CD pipeline.
# The pipeline can only manage resources inside "demo-devops" (ClusterRole
# "admin" bound with a RoleBinding), never the rest of the cluster.
# -----------------------------------------------------------------------------
resource "kubernetes_namespace" "app" {
  metadata {
    name = "demo-devops"
    labels = {
      "pod-security.kubernetes.io/enforce"         = "restricted"
      "pod-security.kubernetes.io/enforce-version" = "latest"
    }
  }
  depends_on = [azurerm_kubernetes_cluster.this]
}

resource "kubernetes_service_account" "deployer" {
  metadata {
    name      = "github-actions-deployer"
    namespace = kubernetes_namespace.app.metadata[0].name
  }
  automount_service_account_token = false
}

resource "kubernetes_role_binding" "deployer" {
  metadata {
    name      = "github-actions-deployer"
    namespace = kubernetes_namespace.app.metadata[0].name
  }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = "admin"
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.deployer.metadata[0].name
    namespace = kubernetes_namespace.app.metadata[0].name
  }
}

# Long-lived token for the service account (stored only in the Terraform
# state and in the GitHub secret KUBE_CONFIG).
resource "kubernetes_secret" "deployer_token" {
  metadata {
    name      = "github-actions-deployer-token"
    namespace = kubernetes_namespace.app.metadata[0].name
    annotations = {
      "kubernetes.io/service-account.name" = kubernetes_service_account.deployer.metadata[0].name
    }
  }
  type                           = "kubernetes.io/service-account-token"
  wait_for_service_account_token = true
}

locals {
  deployer_kubeconfig = yamlencode({
    apiVersion      = "v1"
    kind            = "Config"
    current-context = "github-actions"
    clusters = [{
      name = azurerm_kubernetes_cluster.this.name
      cluster = {
        server                     = local.kube.host
        certificate-authority-data = local.kube.cluster_ca_certificate
      }
    }]
    users = [{
      name = "github-actions-deployer"
      user = { token = kubernetes_secret.deployer_token.data["token"] }
    }]
    contexts = [{
      name = "github-actions"
      context = {
        cluster   = azurerm_kubernetes_cluster.this.name
        user      = "github-actions-deployer"
        namespace = kubernetes_namespace.app.metadata[0].name
      }
    }]
  })
}
