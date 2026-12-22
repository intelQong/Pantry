-- Gives existing items the unit they are really bought in: milk by the litre,
-- eggs by the dozen. Everything used to default to 'pcs'. The names and units
-- come from src/client/lib/catalog.ts and units.ts, as they stood.
--
-- Only touches items still on the 'pcs' default, and leaves alone anything
-- being counted in pieces on purpose: 12 eggs must not become 12 dozen. Past
-- purchases keep the unit they were recorded with.

UPDATE item SET unit = 'litre'
 WHERE unit = 'pcs' AND default_qty = 1
   AND NOT EXISTS (SELECT 1 FROM purchase p WHERE p.item_id = item.id AND p.qty > 5)
   AND NOT EXISTS (SELECT 1 FROM list_entry le WHERE le.item_id = item.id AND le.status = 'pending' AND le.qty > 5)
   AND LOWER(name) IN ('oil', 'cooking oil', 'sunflower oil', 'water', 'cold drinks', 'milk', 'cold drink', 'cola', 'coke', 'labang (buttermilk)', 'labang', 'mustard oil', 'soybean oil', 'olive oil', 'juice', 'soft drinks', 'drinking water');

UPDATE item SET unit = 'dozen'
 WHERE unit = 'pcs' AND default_qty = 1
   AND NOT EXISTS (SELECT 1 FROM purchase p WHERE p.item_id = item.id AND p.qty > 5)
   AND NOT EXISTS (SELECT 1 FROM list_entry le WHERE le.item_id = item.id AND le.status = 'pending' AND le.qty > 5)
   AND LOWER(name) IN ('egg', 'banana', 'eggs', 'bananas');

UPDATE item SET unit = 'kg'
 WHERE unit = 'pcs' AND default_qty = 1
   AND NOT EXISTS (SELECT 1 FROM purchase p WHERE p.item_id = item.id AND p.qty > 5)
   AND NOT EXISTS (SELECT 1 FROM list_entry le WHERE le.item_id = item.id AND le.status = 'pending' AND le.qty > 5)
   AND LOWER(name) IN ('onion', 'potato', 'tomato', 'flour', 'atta', 'dal', 'lentils', 'chicken breast', 'yoghurt', 'curd', 'salt', 'rice', 'potatoes', 'onions', 'youghurt', 'sugar', 'chana dal', 'mugh daal', 'atta (wheat flour)', 'garlic', 'ginger', 'maida (plain flour)', 'maida', 'semolina (suji)', 'semolina', 'masoor dal (red lentils)', 'masoor dal', 'moong dal', 'chickpeas', 'poha (flattened rice)', 'poha', 'basmati rice', 'chinigura rice', 'besan (gram flour)', 'besan', 'muri (puffed rice)', 'muri', 'kidney beans', 'yogurt', 'paneer', 'chicken', 'beef', 'mutton', 'fish', 'hilsa', 'prawns', 'rui (rohu)', 'rui', 'katla', 'pangash', 'tilapia', 'dried fish (shutki)', 'dried fish', 'duck', 'liver', 'tomatoes', 'green chilli', 'carrots', 'cucumber', 'aubergine (brinjal)', 'aubergine', 'okra (lady''s finger)', 'okra', 'pumpkin', 'apples', 'oranges', 'mangoes', 'papaya', 'bitter gourd (korola)', 'bitter gourd', 'ridge gourd (jhinga)', 'ridge gourd', 'radish', 'beans', 'peas', 'capsicum', 'sweet potato', 'mushrooms', 'guava', 'grapes', 'pomegranate', 'litchi', 'dates', 'jaggery (gur)', 'jaggery', 'laundry detergent');

UPDATE item SET unit = 'pack'
 WHERE unit = 'pcs' AND default_qty = 1
   AND NOT EXISTS (SELECT 1 FROM purchase p WHERE p.item_id = item.id AND p.qty > 5)
   AND NOT EXISTS (SELECT 1 FROM list_entry le WHERE le.item_id = item.id AND le.status = 'pending' AND le.qty > 5)
   AND LOWER(name) IN ('tissue', 'black pepper', 'pasta', 'magic masala', 'turmeric powder', 'powdered milk', 'raisin', 'biscuits', 'almonds', 'peanut', 'tea leaves', 'milk powder', 'frozen parata', 'nuggets', 'kalo jeera', 'jeera powder', 'chicken masala', 'pad', 'meat masala', 'bay leaves', 'nutmeg ( joyful)', 'aa batteries', 'dried plums', 'kacchi masala', 'noodles', 'biryani masala', 'oats', 'cornflour', 'vermicelli (shemai)', 'vermicelli', 'cornflakes', 'butter', 'cheese', 'cream', 'ice cream', 'chilli powder', 'cumin', 'coriander powder', 'garam masala', 'cardamom', 'cinnamon', 'mustard seeds', 'fenugreek (methi)', 'fenugreek', 'nigella seeds (kalojira)', 'nigella seeds', 'panch phoron', 'cloves', 'star anise', 'tamarind', 'baking powder', 'yeast', 'tea', 'coffee', 'chips', 'nuts', 'green tea', 'chocolate', 'paratha (frozen)', 'paratha', 'chanachur', 'peanuts', 'raisins', 'cashews', 'instant noodles', 'bin bags', 'razor blades');

UPDATE item SET unit = 'bottle'
 WHERE unit = 'pcs' AND default_qty = 1
   AND NOT EXISTS (SELECT 1 FROM purchase p WHERE p.item_id = item.id AND p.qty > 5)
   AND NOT EXISTS (SELECT 1 FROM list_entry le WHERE le.item_id = item.id AND le.status = 'pending' AND le.qty > 5)
   AND LOWER(name) IN ('chilli sauce', 'naga sauce', 'liquid vim', 'vinegar', 'soy sauce', 'tomato ketchup', 'vanilla essence', 'dish soap', 'floor cleaner', 'toilet cleaner', 'shampoo', 'hand wash');

UPDATE item SET unit = 'jar'
 WHERE unit = 'pcs' AND default_qty = 1
   AND NOT EXISTS (SELECT 1 FROM purchase p WHERE p.item_id = item.id AND p.qty > 5)
   AND NOT EXISTS (SELECT 1 FROM list_entry le WHERE le.item_id = item.id AND le.status = 'pending' AND le.qty > 5)
   AND LOWER(name) IN ('mayonnaise', 'ghee', 'honey', 'mustard paste', 'pickle (achar)', 'pickle');

UPDATE item SET unit = 'loaf'
 WHERE unit = 'pcs' AND default_qty = 1
   AND NOT EXISTS (SELECT 1 FROM purchase p WHERE p.item_id = item.id AND p.qty > 5)
   AND NOT EXISTS (SELECT 1 FROM list_entry le WHERE le.item_id = item.id AND le.status = 'pending' AND le.qty > 5)
   AND LOWER(name) IN ('bread');

UPDATE item SET unit = 'can'
 WHERE unit = 'pcs' AND default_qty = 1
   AND NOT EXISTS (SELECT 1 FROM purchase p WHERE p.item_id = item.id AND p.qty > 5)
   AND NOT EXISTS (SELECT 1 FROM list_entry le WHERE le.item_id = item.id AND le.status = 'pending' AND le.qty > 5)
   AND LOWER(name) IN ('condensed milk');

UPDATE item SET unit = 'bunch'
 WHERE unit = 'pcs' AND default_qty = 1
   AND NOT EXISTS (SELECT 1 FROM purchase p WHERE p.item_id = item.id AND p.qty > 5)
   AND NOT EXISTS (SELECT 1 FROM list_entry le WHERE le.item_id = item.id AND le.status = 'pending' AND le.qty > 5)
   AND LOWER(name) IN ('coriander', 'spinach', 'mint', 'spring onion');

UPDATE item SET unit = 'roll'
 WHERE unit = 'pcs' AND default_qty = 1
   AND NOT EXISTS (SELECT 1 FROM purchase p WHERE p.item_id = item.id AND p.qty > 5)
   AND NOT EXISTS (SELECT 1 FROM list_entry le WHERE le.item_id = item.id AND le.status = 'pending' AND le.qty > 5)
   AND LOWER(name) IN ('kitchen towels', 'aluminium foil', 'toilet paper');
