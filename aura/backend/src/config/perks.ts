export interface PerkDefinition {
  token: string;
  name: string;
  threshold: number;
  benefits: string[];
}

export const PERKS: PerkDefinition[] = [
  {
    token: "TSLA",
    name: "Tesla",
    threshold: 10,
    benefits: [
      "Free FSD subscription",
      "Early access to new models",
      "Supercharger credits: 500 kWh/year",
      "Tesla merch store: 25% off",
    ],
  },
  {
    token: "KO",
    name: "Coca-Cola",
    threshold: 25,
    benefits: ["Annual merch box", "VIP event invitations"],
  },
  {
    token: "NFLX",
    name: "Netflix",
    threshold: 5,
    benefits: [
      "30% off Premium plan",
      "Early access to originals (48hr)",
      "Free Netflix shop merch annually",
      "Virtual premiere invitations",
    ],
  },
  {
    token: "AMZN",
    name: "Amazon",
    threshold: 15,
    benefits: ["Free Prime membership"],
  },
  {
    token: "AAPL",
    name: "Apple",
    threshold: 20,
    benefits: ["Free AppleCare+ on all devices"],
  },
  {
    token: "NVDA",
    name: "NVIDIA",
    threshold: 50,
    benefits: ["Early GPU access program"],
  },
  {
    token: "SPOT",
    name: "Spotify",
    threshold: 8,
    benefits: ["Premium Family 25% off"],
  },
];
