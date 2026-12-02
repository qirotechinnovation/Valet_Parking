const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const multer = require("multer");

const hotelImageDirectory = path.resolve(__dirname, "../../uploads/hotel-images");
fs.mkdirSync(hotelImageDirectory, { recursive: true });

const extensionsByMimeType = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, callback) => callback(null, hotelImageDirectory),
    filename: (req, file, callback) => {
      const extension = extensionsByMimeType.get(file.mimetype);
      callback(null, `${Date.now()}-${crypto.randomUUID()}${extension}`);
    },
  }),
  // Intentionally no fileSize limit: hotel images may be large.
  fileFilter: (req, file, callback) => {
    if (!extensionsByMimeType.has(file.mimetype)) {
      const error = new Error("Only JPEG, PNG and WebP images are allowed.");
      error.status = 400;
      return callback(error);
    }
    return callback(null, true);
  },
});

module.exports = upload;
module.exports.hotelImageDirectory = hotelImageDirectory;
