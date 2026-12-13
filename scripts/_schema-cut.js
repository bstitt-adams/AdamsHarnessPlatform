const fs=require("fs");
let src=fs.readFileSync("lib/schema.ts","utf8");
// 1) integrations.apollo block
src=src.replace(/  integrations: \{\n    apollo\?: \{\n      apiKey\?: string;\n      accountId\?: string;\n      status: "connected" \| "disconnected" \| "error";\n      lastTested\?: Timestamp;\n    \};\n/, "  integrations: {\n");
// 2) Apollo types block: header comment through ApolloSavedListDoc closing `}` (before CalendarEventDoc comment)
const apolloStart=src.indexOf("// ============================================================================\n// Apollo Purchased Contacts");
const calIdx=src.indexOf("/** Calendar Event (built-in calendar) */");
if(apolloStart<0||calIdx<0) throw new Error("apollo bounds not found");
src=src.slice(0,apolloStart)+src.slice(calIdx);
// 3) availability/booking block: header through BookingDoc `}` (before Software License Keys header)
const availStart=src.indexOf("// ============================================================================\n// Team Member Availability & Booking Types");
const licStart=src.indexOf("// ============================================================================\n// Software License Keys");
if(availStart<0||licStart<0||licStart<availStart) throw new Error("avail bounds not found");
src=src.slice(0,availStart)+src.slice(licStart);
// 4) ToolType union entry
src=src.replace("  | 'apollo-search'\n","");
// 5) COLLECTIONS entries
src=src.replace(/  \/\/ Apollo Purchased Contacts\n  APOLLO_PURCHASED_CONTACTS: "apolloPurchasedContacts",\n  \/\/ Apollo Saved Lists\n  APOLLO_SAVED_LISTS: "apolloSavedLists",\n/,"");
src=src.replace(/  \/\/ Team Member Availability & Bookings\n  TEAM_MEMBER_AVAILABILITY: "teamMemberAvailability",\n  BOOKINGS: "bookings",\n/,"");
fs.writeFileSync("lib/schema.ts",src);
console.log("schema cut done; remaining apollo/booking refs:",(src.match(/pollo|ooking|vailab/g)||[]).length);
