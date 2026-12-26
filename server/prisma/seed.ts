// Fills the menu with sample items for testing.
// Run on purpose with: npm run db:seed  (it never runs by itself)
// Safe to run twice: items that already exist are skipped.
import { prisma } from "../src/db.js";
import type { Category } from "../src/generated/prisma/client.js";

const sampleMenu: {
  name: string;
  category: Category;
  price: string;
  stock: number;
  description?: string;
}[] = [
  { name: "Vegetable Spring Rolls", category: "STARTER", price: "650.00", stock: 20 },
  { name: "Devilled Chicken", category: "STARTER", price: "1450.00", stock: 12 },
  { name: "Chicken Fried Rice", category: "MAIN", price: "1350.00", stock: 25 },
  { name: "Chicken Kottu", category: "MAIN", price: "1250.00", stock: 15 },
  { name: "Rice and Curry", category: "MAIN", price: "950.00", stock: 30, description: "Rice with 3 vegetable curries" },
  { name: "Seafood Noodles", category: "MAIN", price: "1650.00", stock: 4 },
  { name: "Watalappan", category: "DESSERT", price: "450.00", stock: 10 },
  { name: "Ice Cream", category: "DESSERT", price: "350.00", stock: 0 },
  { name: "Mango Juice", category: "DRINK", price: "500.00", stock: 3 },
  { name: "Iced Coffee", category: "DRINK", price: "550.00", stock: 18 },
];

let added = 0;
for (const item of sampleMenu) {
  const existing = await prisma.menuItem.findUnique({ where: { name: item.name } });
  if (!existing) {
    await prisma.menuItem.create({ data: item });
    added++;
  }
}

console.log(`Menu: added ${added} item(s), skipped ${sampleMenu.length - added}.`);

// Tables 1-8 with different sizes.
const sampleTables = [2, 2, 4, 4, 4, 6, 6, 8];
let tablesAdded = 0;
for (const [index, seats] of sampleTables.entries()) {
  const number = index + 1;
  const existing = await prisma.restaurantTable.findUnique({ where: { number } });
  if (!existing) {
    await prisma.restaurantTable.create({ data: { number, seats } });
    tablesAdded++;
  }
}
console.log(`Tables: added ${tablesAdded}, skipped ${sampleTables.length - tablesAdded}.`);

await prisma.$disconnect();
