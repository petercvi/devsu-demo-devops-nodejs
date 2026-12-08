variable "subscription_id" {
  description = "Azure subscription id (az account show --query id -o tsv)."
  type        = string
}

variable "project" {
  description = "Prefix for every resource name."
  type        = string
  default     = "demo-devops"
}

variable "location" {
  description = "Azure region. Azure for Students only allows some regions."
  type        = string
  default     = "chilecentral"
}

variable "kubernetes_version" {
  description = "AKS version. null = default version of the region."
  type        = string
  default     = null
}

variable "node_vm_size" {
  description = "VM size of the node pool (2 vCPU / 4-8 GiB is enough)."
  type        = string
  default     = "Standard_B2s_v2"
}

variable "node_min_count" {
  description = "Minimum nodes (cluster autoscaler)."
  type        = number
  default     = 2
}

variable "node_max_count" {
  description = "Maximum nodes (cluster autoscaler). Keep within the subscription vCPU quota."
  type        = number
  default     = 3
}

variable "dns_label" {
  description = "Public DNS label: <dns_label>.<location>.cloudapp.azure.com"
  type        = string
}

variable "traefik_chart_version" {
  type    = string
  default = "43.1.0"
}

variable "cert_manager_chart_version" {
  type    = string
  default = "v1.21.3"
}

variable "tags" {
  type = map(string)
  default = {
    project    = "demo-devops"
    managed-by = "terraform"
    purpose    = "devsu-technical-test"
  }
}
