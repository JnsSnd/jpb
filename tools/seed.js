/* JNS Budget — test seed data (helper only, not used by the app).
 * Evaluate inside the page (e.g. Playwright page.evaluate). Adds 20 realistic PHP
 * transactions over the last 10 days (incl. today & yesterday), then persist().
 * Deterministic amounts so screenshots are comparable between runs.
 */
(function seedJnsBudget(){
  const byName=n=>(S.categories.find(c=>c.name.toLowerCase()===n.toLowerCase())||S.categories[0]).id;
  const now=getNow();
  const day=back=>{const d=new Date(now.getFullYear(),now.getMonth(),now.getDate()-back);
    return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
  const rows=[
    [0,'expense',13,'Jeep fare','Transport'],
    [0,'expense',185,'Lunch at Jollibee','Food & Dining'],
    [0,'expense',95,'Iced coffee','Food & Dining'],
    [1,'expense',13,'Jeep fare','Transport'],
    [1,'expense',1250.5,'Groceries — SM Hypermarket','Shopping'],
    [1,'income',2500,'Freelance logo design','Salary'],
    [2,'expense',220,'Grab ride home','Transport'],
    [2,'expense',350,'Pharmacy — vitamins','Health'],
    [3,'expense',1899,'Meralco bill','Utilities'],
    [3,'expense',160,'Merienda','Food & Dining'],
    [4,'expense',450,'Movie tickets','Entertainment'],
    [5,'income',18000,'Salary — 15th cutoff','Salary'],
    [5,'expense',2000,'Emergency fund deposit','Savings'],
    [6,'expense',799,'New t-shirt','Shopping'],
    [6,'expense',13,'Jeep fare','Transport'],
    [7,'expense',1299,'PLDT Fiber','Utilities'],
    [8,'expense',240,'Dinner — Mang Inasal','Food & Dining'],
    [8,'expense',60,'Load / e-load','Others'],
    [9,'expense',520,'Gas — motorcycle','Transport'],
    [9,'income',750,'Sold old phone case','Others'],
  ];
  rows.forEach(([back,type,amount,desc,cat])=>S.transactions.push({id:uid(),type,amount,desc,catId:byName(cat),date:day(back)}));
  persist();
  return S.transactions.length;
})();
