"""
Kaggle-inspired Indian Grocery Dataset for ArdhSanik Canteen.
Contains realistic grocery products across multiple categories for initial seeding.
After initial seeding, the owner (Arbind Gupta / Ayush Kumar Gupta) can freely
add, edit, mark out of stock with availability notes, or remove products.
"""

KAGGLE_GROCERY_SEED = [
    {
        "name": "Aashirvaad Shudh Chakki Atta",
        "brand": "Aashirvaad",
        "category": "Staples & Grains",
        "unit": "5 kg",
        "rate": 245.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🌾",
        "description": "100% whole wheat chakki atta for soft rotis."
    },
    {
        "name": "India Gate Basmati Rice Classic",
        "brand": "India Gate",
        "category": "Staples & Grains",
        "unit": "1 kg",
        "rate": 148.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🍚",
        "description": "Aged extra-long grain aromatic basmati rice."
    },
    {
        "name": "Tata Sampann Toor Dal (Arhar)",
        "brand": "Tata Sampann",
        "category": "Staples & Grains",
        "unit": "1 kg",
        "rate": 172.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🫘",
        "description": "Unpolished high-protein yellow pigeon peas."
    },
    {
        "name": "Tata Salt Vacuum Evaporated",
        "brand": "Tata",
        "category": "Staples & Grains",
        "unit": "1 kg",
        "rate": 28.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🧂",
        "description": "Iodized pure crystal salt for daily cooking."
    },
    {
        "name": "Madhur Pure & Hygienic Sugar",
        "brand": "Madhur",
        "category": "Staples & Grains",
        "unit": "1 kg",
        "rate": 52.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🍬",
        "description": "Sulphur-free fine white crystal sugar."
    },
    {
        "name": "Rajdhani Besan (Gram Flour)",
        "brand": "Rajdhani",
        "category": "Staples & Grains",
        "unit": "500 g",
        "rate": 58.0,
        "in_stock": False,
        "availability_note": "Available tomorrow after 10:00 AM",
        "image_emoji": "🌾",
        "description": "Finely ground 100% chana dal besan."
    },
    {
        "name": "Fortune Sunlite Refined Sunflower Oil",
        "brand": "Fortune",
        "category": "Oils & Ghee",
        "unit": "1 L",
        "rate": 135.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🌻",
        "description": "Light, healthy refined sunflower cooking oil."
    },
    {
        "name": "Dhara Kachi Ghani Mustard Oil",
        "brand": "Dhara",
        "category": "Oils & Ghee",
        "unit": "1 L",
        "rate": 158.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🫒",
        "description": "Cold-pressed pungent kachi ghani mustard oil."
    },
    {
        "name": "Amul Pure Cow Ghee",
        "brand": "Amul",
        "category": "Oils & Ghee",
        "unit": "500 ml",
        "rate": 325.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🧈",
        "description": "Rich granular desi ghee made from fresh milk fat."
    },
    {
        "name": "Saffola Gold Blended Cooking Oil",
        "brand": "Saffola",
        "category": "Oils & Ghee",
        "unit": "1 L",
        "rate": 175.0,
        "in_stock": False,
        "availability_note": "Restocking on Monday morning",
        "image_emoji": "🫗",
        "description": "Dual-seed heart-friendly edible oil."
    },
    {
        "name": "Amul Taaza Toned Milk",
        "brand": "Amul",
        "category": "Dairy & Bakery",
        "unit": "1 L",
        "rate": 54.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🥛",
        "description": "UHT treated fresh toned milk tetra pack."
    },
    {
        "name": "Amul Pasteurised Butter",
        "brand": "Amul",
        "category": "Dairy & Bakery",
        "unit": "100 g",
        "rate": 58.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🧈",
        "description": "Classic salted creamy table butter."
    },
    {
        "name": "Mother Dairy Fresh Paneer",
        "brand": "Mother Dairy",
        "category": "Dairy & Bakery",
        "unit": "200 g",
        "rate": 92.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🧀",
        "description": "Soft, fresh malai paneer block."
    },
    {
        "name": "Harvest Gold Whole Wheat Bread",
        "brand": "Harvest Gold",
        "category": "Dairy & Bakery",
        "unit": "400 g",
        "rate": 45.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🍞",
        "description": "Soft daily whole wheat sandwich bread."
    },
    {
        "name": "MDH Deggi Mirch Powder",
        "brand": "MDH",
        "category": "Spices & Masalas",
        "unit": "100 g",
        "rate": 94.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🌶️",
        "description": "Mildly spiced rich red chilli blend for colour and flavour."
    },
    {
        "name": "Everest Turmeric (Haldi) Powder",
        "brand": "Everest",
        "category": "Spices & Masalas",
        "unit": "200 g",
        "rate": 72.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "✨",
        "description": "Pure natural curcumin-rich turmeric powder."
    },
    {
        "name": "Catch Garam Masala",
        "brand": "Catch",
        "category": "Spices & Masalas",
        "unit": "100 g",
        "rate": 85.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🫙",
        "description": "Aromatic blend of whole roasted Indian spices."
    },
    {
        "name": "Tata Sampann Coriander (Dhaniya) Powder",
        "brand": "Tata Sampann",
        "category": "Spices & Masalas",
        "unit": "200 g",
        "rate": 64.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🌿",
        "description": "Natural oil-retaining ground coriander."
    },
    {
        "name": "Maggi 2-Minute Masala Noodles",
        "brand": "Maggi",
        "category": "Snacks & Beverages",
        "unit": "280 g (4 Pack)",
        "rate": 56.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🍜",
        "description": "India's favourite instant masala noodles."
    },
    {
        "name": "Parle-G Original Gluco Biscuits",
        "brand": "Parle",
        "category": "Snacks & Beverages",
        "unit": "250 g",
        "rate": 25.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🍪",
        "description": "Classic tea-time glucose biscuits."
    },
    {
        "name": "Brooke Bond Red Label Tea",
        "brand": "Red Label",
        "category": "Snacks & Beverages",
        "unit": "500 g",
        "rate": 265.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🍵",
        "description": "Strong CTC Assam tea leaves for rich chai."
    },
    {
        "name": "Nescafe Classic Instant Coffee",
        "brand": "Nescafe",
        "category": "Snacks & Beverages",
        "unit": "90 g",
        "rate": 210.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "☕",
        "description": "100% pure instant granulated coffee."
    },
    {
        "name": "Haldiram's Aloo Bhujia",
        "brand": "Haldiram's",
        "category": "Snacks & Beverages",
        "unit": "400 g",
        "rate": 98.0,
        "in_stock": False,
        "availability_note": "New stock arriving in 2 days",
        "image_emoji": "🥨",
        "description": "Crispy spiced potato and gram flour namkeen."
    },
    {
        "name": "Dabur Pure Honey",
        "brand": "Dabur",
        "category": "Snacks & Beverages",
        "unit": "500 g",
        "rate": 199.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🍯",
        "description": "100% pure NMR-tested natural honey."
    },
    {
        "name": "Fresh Farm Potatoes (Aloo)",
        "brand": "Local Farm",
        "category": "Fruits & Vegetables",
        "unit": "1 kg",
        "rate": 32.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🥔",
        "description": "Fresh medium-sized farm potatoes."
    },
    {
        "name": "Fresh Red Onions (Pyaz)",
        "brand": "Local Farm",
        "category": "Fruits & Vegetables",
        "unit": "1 kg",
        "rate": 42.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🧅",
        "description": "Crisp Nashik red onions for daily cooking."
    },
    {
        "name": "Desi Tomatoes (Tamatar)",
        "brand": "Local Farm",
        "category": "Fruits & Vegetables",
        "unit": "1 kg",
        "rate": 38.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🍅",
        "description": "Juicy ripe red tomatoes."
    },
    {
        "name": "Fresh Green Bananas",
        "brand": "Local Farm",
        "category": "Fruits & Vegetables",
        "unit": "1 Dozen",
        "rate": 60.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🍌",
        "description": "Sweet naturally ripened bananas."
    },
    {
        "name": "Surf Excel Easy Wash Detergent",
        "brand": "Surf Excel",
        "category": "Personal & Home Care",
        "unit": "1 kg",
        "rate": 132.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🧺",
        "description": "Stain-removing laundry detergent powder."
    },
    {
        "name": "Vim Dishwash Gel Lemon",
        "brand": "Vim",
        "category": "Personal & Home Care",
        "unit": "500 ml",
        "rate": 105.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🍋",
        "description": "Concentrated lemon grease-cutter dishwash gel."
    },
    {
        "name": "Colgate Strong Teeth Toothpaste",
        "brand": "Colgate",
        "category": "Personal & Home Care",
        "unit": "200 g",
        "rate": 115.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🪥",
        "description": "Calcium-boost anticavity toothpaste."
    },
    {
        "name": "Dettol Original Germ Protection Soap",
        "brand": "Dettol",
        "category": "Personal & Home Care",
        "unit": "125 g (Pack of 3)",
        "rate": 138.0,
        "in_stock": True,
        "availability_note": "Available now",
        "image_emoji": "🧼",
        "description": "Trusted antibacterial bathing soap bars."
    }
]
