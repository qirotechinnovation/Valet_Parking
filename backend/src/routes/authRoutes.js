const express = require("express");

const {
  login,
  refreshSession,
  registerCustomer,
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

/* Passwordless customer portal entry by the phone in the portal URL. */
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
