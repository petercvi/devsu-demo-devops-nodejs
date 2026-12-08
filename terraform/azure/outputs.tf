output "resource_group" {
  value = azurerm_resource_group.this.name
}

output "aks_cluster_name" {
  value = azurerm_kubernetes_cluster.this.name
}

output "aks_kubernetes_version" {
  value = azurerm_kubernetes_cluster.this.current_kubernetes_version
}

output "get_credentials_command" {
  value = "az aks get-credentials -g ${azurerm_resource_group.this.name} -n ${azurerm_kubernetes_cluster.this.name}"
}

output "ingress_public_ip" {
  value = try(data.kubernetes_service.traefik.status[0].load_balancer[0].ingress[0].ip, null)
}

output "app_fqdn" {
  description = "Public DNS name of the application."
  value       = "${var.dns_label}.${azurerm_resource_group.this.location}.cloudapp.azure.com"
}

output "app_url" {
  value = "https://${var.dns_label}.${azurerm_resource_group.this.location}.cloudapp.azure.com/api/users"
}

output "deployer_kubeconfig" {
  description = "Namespace-scoped kubeconfig for GitHub Actions (secret KUBE_CONFIG)."
  value       = local.deployer_kubeconfig
  sensitive   = true
}
