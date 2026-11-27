import "../admin_dashboard/LuxuryDashboardView.css";

const DashboardHero = ({ greeting, title = "Welcome Back!", children }) => (
  <section className="lux-welcome-banner">
    <div className="lux-welcome-text">
      <span className="lux-welcome-greeting">{greeting}</span>
      <h1 className="lux-welcome-title admin-page-title">{title}</h1>
      {children}
    </div>

    <div className="lux-welcome-visual">
      <img
        src="/welcome-hero-banner.jpg"
        alt="Valet Parking Luxury Service"
        className="lux-welcome-img"
      />
      <div className="lux-welcome-overlay dashboard-hero-feather" />
    </div>
  </section>
);

export default DashboardHero;
