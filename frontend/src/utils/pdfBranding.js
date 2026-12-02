const LOGO_ASPECT_RATIO = 1536 / 449;

export const loadConradPuneLogoDataUrl = async () => {
  const response = await fetch("/conrad-pune-logo-transparent.png", { cache: "force-cache" });
  if (!response.ok) throw new Error("Unable to load the Conrad Pune PDF logo.");

  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Unable to prepare the Conrad Pune PDF logo."));
    reader.readAsDataURL(blob);
  });
};

export const addConradPuneLogo = (pdf, logoDataUrl, x, y, width) => {
  const height = width / LOGO_ASPECT_RATIO;
  pdf.addImage(logoDataUrl, "PNG", x, y, width, height);
  return { width, height };
};
