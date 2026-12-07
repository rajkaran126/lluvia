/** @type {import('tailwindcss').Config} */
module.exports = {
  theme: {
    extend: {
      colors: {
        "metallic-crimson": "#C9184A",
        "metallic-ruby": "#C1121F",
        "metallic-rose-pink": "#FF758F",
        "metallic-rose-gold": "#C58A82",
        "metallic-pearl": "#F8F4F6",
        "deep-burgundy": "#590D22",
        "soft-blush": "#FFE5EC",
        charcoal: "#261C20",
        "muted-rose": "#79515E",
      },
      backgroundImage: {
        "gradient-crimson":
          "linear-gradient(135deg, #590D22 0%, #C9184A 30%, #FF9DB5 49%, #A4133C 72%, #C9184A 100%)",
        "gradient-ruby":
          "linear-gradient(135deg, #67000D 0%, #C1121F 30%, #FF8585 49%, #9D0208 72%, #C1121F 100%)",
        "gradient-rose-pink":
          "linear-gradient(135deg, #AD496B 0%, #FF758F 30%, #FFE0EA 49%, #D85C85 72%, #FF758F 100%)",
        "gradient-rose-gold":
          "linear-gradient(135deg, #98645D 0%, #D6A19A 30%, #FFE6DE 49%, #B87F77 72%, #C58A82 100%)",
        "gradient-pearl":
          "linear-gradient(135deg, #E5DCE0 0%, #F8F4F6 35%, #FFFFFF 55%, #F3E9ED 100%)",
      },
      fontFamily: {
        display: ["var(--font-playfair)", "Georgia", "serif"],
        body: ["var(--font-inter)", "system-ui", "sans-serif"],
      },
      borderRadius: {
        sm: "8px",
        md: "12px",
        lg: "16px",
        xl: "24px",
      },
      boxShadow: {
        soft: "0 2px 8px rgba(89, 13, 34, 0.08)",
        elevated: "0 8px 24px rgba(89, 13, 34, 0.12)",
        metallic: "0 4px 16px rgba(201, 24, 74, 0.18)",
      },
    },
  },
};
