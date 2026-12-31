// The keys. This is the only file you change when your keys change.
//
// label  exactly the class name in Teachable Machine
// name   short name on the button
// opens  fits in the sentence "This opens ..."
// color  marker colour for this key, light enough for black text
const KEYS = [
  { label: "House keys",              name: "House",     opens: "your house",           color: "#a9cf46" },
  { label: "Dorm keys - first door",  name: "Dorm 1",    opens: "the first dorm door",  color: "#f59a4f" },
  { label: "Dorm keys - second door", name: "Dorm 2",    opens: "the second dorm door", color: "#7cc4ee" },
  { label: "Bike keys - fast lock",   name: "Fast lock", opens: "the fast bike lock",   color: "#ffd93b" },
  { label: "Bike keys - u-lock",      name: "U-lock",    opens: "the bike U-lock",      color: "#c3a4ec" },
];

// Class with photos without a key (table, hand, background)
const EMPTY_LABEL = "Nothing";

// Optional class with photos of keys that are not yours. Without that class, nothing happens.
const OTHER_LABEL = "Other keys";
