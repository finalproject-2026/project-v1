// Development examples only. These values are unrelated to any catalog place.
export const spotPreview = {
  category: "Temple",
  rating: { score: 4.4, count: 126 },
  fees: [
    { visitor_class: "adult", amount_paise: 5000, per: "person" },
    { visitor_class: "child", amount_paise: 2000, per: "person" },
  ],
  timings: [
    { label: "Tuesday–Sunday", value: "9:00 am – 5:00 pm" },
    { label: "Last entry", value: "4:30 pm" },
    { label: "Closed", value: "Monday" },
  ],
  stations: {
    airport: { name: "Example Airport", metres: 125000 },
    railway_station: { name: "Example Junction", metres: 4800 },
    bus_stand: { name: "Example Bus Stand", metres: 1200 },
  },
} as const;
