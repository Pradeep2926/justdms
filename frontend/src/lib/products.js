import api, { API_BASE_URL } from "../api/api";

export function formatRupees(paise) {
  const rupees = Number(paise || 0) / 100;
  return `₹${rupees.toLocaleString("en-IN", { minimumFractionDigits: rupees % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

export function formatFileSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Cover URLs from the API are paths on the API host.
export function assetUrl(path) {
  if (!path) return null;
  return /^(https?:|blob:|data:)/.test(path) ? path : `${API_BASE_URL}${path}`;
}

export function productLink(slug) {
  return `${window.location.origin}/p/${slug}`;
}

export function orderDownloadUrl(token) {
  return `${API_BASE_URL}/products/public/orders/${token}/download`;
}

export function errorMessage(error, fallback) {
  return error?.response?.data?.error || fallback;
}

// Sends the file's bytes as-is so large PDFs don't have to be base64 encoded.
export function uploadProductFile(productId, kind, file, onProgress) {
  return api.put(`/products/${productId}/${kind}`, file, {
    headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name).slice(0, 200) },
    onUploadProgress: (event) => onProgress?.(event.total ? Math.round((event.loaded / event.total) * 100) : 0),
  });
}

export const MAX_PDF_MB = 25;
export const MAX_COVER_MB = 5;
