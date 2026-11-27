const express = require("express");

const {
  login,
  refreshSession,
  registerCustomer,
  createCustomerPortalToken,
  customerTokenLogin,
  getPublicBranches,
  registerStaff
} = require("../controllers/authController");

const authenticate = require("../middleware/authMiddleware");
const authorizeRoles = require("../middleware/roleMiddleware");

const router = express.Router();

/*
|--------------------------------------------------------------------------
| Staff + Customer Login
|--------------------------------------------------------------------------
*/
router.post("/login", login);
router.post("/refresh", refreshSession);

/*
|--------------------------------------------------------------------------
| Staff Registration & Public Branches
|--------------------------------------------------------------------------
*/
router.get("/branches", getPublicBranches);
router.post("/staff-register", registerStaff);

/*
|--------------------------------------------------------------------------
| Customer Registration
|--------------------------------------------------------------------------
*/
router.post("/customer-register", registerCustomer);

/*
|--------------------------------------------------------------------------
| Secure Customer Portal Access
|--------------------------------------------------------------------------
*/
router.post(
  "/customer-portal-token",
  authenticate,
  authorizeRoles("parking_admin", "super_admin", "valet", "valet_attendant"),
  createCustomerPortalToken
);
router.post("/customer-token-login", customerTokenLogin);

/*
|--------------------------------------------------------------------------
| Current Authenticated User
|--------------------------------------------------------------------------
*/
router.get("/me", authenticate, async (req, res) => {
  res.status(200).json({
    success: true,
    message: "Authenticated user",
    user: req.authUser
  });
});

module.exports = router;
