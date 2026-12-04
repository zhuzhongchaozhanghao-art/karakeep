import { z } from "zod";

import { getPluginSettings } from "./settings";

const zUploadResult = z.object({
  assetId: z.string(),
  contentType: z.string().optional(),
  fileName: z.string().optional(),
});

export async function uploadAsset(file: File) {
  const settings = await getPluginSettings();
  if (!settings.address || !settings.apiKey) {
    throw new Error("Karakeep is not configured. Please sign in first.");
  }

  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${settings.address}/api/assets`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.apiKey}`,
      ...settings.customHeaders,
    },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to upload asset: ${response.status} ${errorText}`);
  }
  return zUploadResult.parse(await response.json());
}
