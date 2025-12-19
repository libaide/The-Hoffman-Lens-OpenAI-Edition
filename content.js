// === GLOBAL CONFIG ===
let isGlassesOn = false;
let observer = null;
let processingQueue = new Set(); 
let batchInterval = null;
let scrambleInterval = null;
let activeScrambleElements = new Set(); 
const BATCH_DELAY = 2500; // Slightly faster for feeds

// === MAIN LOGIC ===
(async function() {
  const existingStyle = document.getElementById('hoffman-style');
  if (existingStyle) {
    turnOffGlasses();
  } else {
    await turnOnGlasses();
  }
})();

async function turnOffGlasses() {
  isGlassesOn = false;
  if (observer) observer.disconnect();
  if (batchInterval) clearInterval(batchInterval);
  if (scrambleInterval) clearInterval(scrambleInterval);
  
  document.getElementById('hoffman-style')?.remove();
  document.getElementById('hoffman-bs-meter')?.remove();
  document.body.style.filter = "";

  const modifiedElements = document.querySelectorAll('[data-original-text]');
  modifiedElements.forEach(el => {
    el.innerText = el.getAttribute('data-original-text');
    el.style.cssText = ""; 
    el.removeAttribute('data-original-text');
    el.removeAttribute('data-hoffman-id');
  });

  processingQueue.clear();
  activeScrambleElements.clear();
}

async function turnOnGlasses() {
  isGlassesOn = true;

  const data = await chrome.storage.local.get("openaiKey");
  const apiKey = data.openaiKey;
  if (!apiKey) {
    alert("Please enter your API Key in the extension popup first.");
    return;
  }

  // 1. Visual Filter
  const style = document.createElement('style');
  style.id = 'hoffman-style';
  style.innerHTML = `
    body { filter: grayscale(100%) contrast(120%) !important; }
    h1, h2, h3, h4, h5, h6, button, a.btn, .btn, p, span, li { 
      font-family: 'Courier New', 'Impact', sans-serif !important; 
    }
  `;
  document.head.appendChild(style);

  startScrambleEffect();
  scanAndQueue(document.body);
  processBatch(apiKey, true); 
  startObserver();

  batchInterval = setInterval(() => {
    processBatch(apiKey, false);
  }, BATCH_DELAY);
}

// === HELPER: Platform Specific Personalities ===
function getPlatformConfig() {
  const host = window.location.hostname;
  
  if (host.includes('linkedin')) {
    return {
      name: "LINKEDIN",
      instructions: `
        MODE: CORPORATE SATIRE (LINKEDIN).
        The user is reading LinkedIn posts. 
        Translate "Professional Updates" into "DESPERATE CRIES FOR VALIDATION".
        
        EXAMPLES:
        "I'm humbled to announce..." -> "I AM BEGGING FOR ATTENTION"
        "Great synergy with the team" -> "WE SURVIVED ANOTHER POINTLESS MEETING"
        "Looking for new opportunities" -> "PLEASE HIRE ME I AM BROKE"
        "Here are 5 tips for leadership" -> "LISTICLE WRITTEN BY CHATGPT"
        "Grateful for the award" -> "SHINY OBJECT TO HIDE MY INSECURITY"
      `
    };
  } else if (host.includes('twitter') || host.includes('x.com') || host.includes('facebook') || host.includes('instagram') || host.includes('threads')) {
    return {
      name: "SOCIAL_MEDIA",
      instructions: `
        MODE: SOCIAL SATIRE (TWITTER/FB/IG).
        The user is reading social media feeds.
        Translate "Lifestyle/Opinions" into "NARCISSISM & DOOMSCROLLING".
        
        EXAMPLES:
        "Living my best life" -> "PERFORMING HAPPINESS FOR STRANGERS"
        "Unpopular opinion:" -> "PLEASE FIGHT ME IN THE COMMENTS"
        "Look at this sunset" -> "VALIDATE MY EXISTENCE"
        "Politics is broken" -> "SCREAMING INTO THE VOID"
        "Link in bio" -> "GIVE ME MONEY"
      `
    };
  } else {
    // Default for generic web
    return {
      name: "GENERIC_WEB",
      instructions: `
        MODE: GENERAL CAPITALISM.
        Translate marketing and headlines into CYNICAL REALITY.
        Focus on selling, clicking, and subscribing.
        Example: "Buy Now" -> "CONSUME"
      `
    };
  }
}

// === HELPER: Find Targets ===
function scanAndQueue(rootElement) {
  if (!isGlassesOn) return;

  const targets = rootElement.querySelectorAll('h1, h2, h3, h4, h5, h6, button, a, p, li, span, div[dir="auto"]');
  
  targets.forEach((el, index) => {
    if (el.hasAttribute('data-hoffman-id')) return;
    if (processingQueue.has(el)) return;

    // PROTECTION: Skip Navigation & UI
    if (el.closest('nav') || el.closest('header') || el.closest('footer')) return;
    if (el.closest('.nav') || el.closest('.menu') || el.closest('[role="navigation"]')) return;
    
    // PROTECTION: Skip Input areas (don't change what the user types!)
    if (el.isContentEditable) return; 

    // PROTECTION: Skip Images/Video containers
    // (Relaxed check: allow small icons/emojis, skip big media)
    if (el.querySelector('video, canvas')) return; 
    if (el.querySelectorAll('img').length > 2) return; // Skip if it's mostly images

    const text = el.innerText.trim();
    const len = text.length;
    const tag = el.tagName;
    
    let isValidTarget = false;

    // HEURISTICS
    const isHeadline = ['H1','H2','H3','H4','H5'].includes(tag);
    // Twitter/LinkedIn often use spans or divs for post body
    const isBodyText = (tag === 'P' || tag === 'SPAN' || tag === 'DIV' || tag === 'LI'); 
    
    // LOGIC:
    // 1. Headlines: Keep short
    // 2. Body Text: Capture Tweets/Posts (up to 500 chars)
    if (isHeadline && len > 5) isValidTarget = true;
    else if (isBodyText && len > 30 && len < 600) {
        // Ensure it has spaces (filters out weird code strings)
        if (text.includes(' ')) isValidTarget = true;
    }

    if (isValidTarget) {
      if (!el.getAttribute('data-original-text')) {
         el.setAttribute('data-original-text', el.innerText);
      }
      
      const uniqueId = Math.random().toString(36).substr(2, 9);
      el.dataset.hoffmanId = uniqueId;
      
      processingQueue.add(el);
      activeScrambleElements.add(el); 
    }
  });
}

// === CORE: Call OpenAI ===
async function processBatch(apiKey, isInitialLoad) {
  if (processingQueue.size === 0) return;

  const batch = Array.from(processingQueue);
  processingQueue.clear(); 

  const textList = batch.map(el => el.getAttribute('data-original-text')); 
  const platform = getPlatformConfig(); // GET THE PERSONALITY

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content: `You are 'The Hoffman Lens'. 
            
            ${platform.instructions}

            === GENERAL RULES ===
            1. IGNORE Proper Names, Locations, Dates.
            2. IGNORE UI elements ("Like", "Comment", "Share", "Reply").
            3. IGNORE Pure News/Facts (unless spin is obvious).
            
            STYLE:
            - Use ALL CAPS.
            - Be funny, satirical, and dark.
            - Keep it concise (max 15 words).
            - If text is a name or UI element, return "null".

            OUTPUT JSON:
            {
              "translations": { "original text": "translated text OR null" },
              "bs_score": <1-10>,
              "verdict": "<2 words>"
            }`
          },
          {
            role: "user",
            content: JSON.stringify(textList)
          }
        ],
        response_format: { type: "json_object" }
      })
    });

    const result = await response.json();
    let content = result.choices[0].message.content;
    content = content.replace(/```json/g, '').replace(/```/g, '').trim();
    const parsedData = JSON.parse(content);
    const translations = parsedData.translations || {};

    batch.forEach(el => {
      const original = el.getAttribute('data-original-text');
      const newText = translations[original];

      activeScrambleElements.delete(el);

      if (newText && newText !== original && newText !== "null") {
        el.innerText = newText;
        
        // Styles
        el.style.setProperty('background-color', 'black', 'important');
        el.style.setProperty('color', 'white', 'important');
        el.style.setProperty('font-family', 'Impact, sans-serif', 'important');
        el.style.setProperty('text-transform', 'uppercase', 'important');
        el.style.setProperty('box-shadow', '0 0 4px black', 'important'); 
        
        // Formatting for longer posts
        if (newText.length > 50) {
            el.style.setProperty('font-size', '14px', 'important');
            el.style.setProperty('line-height', '1.4', 'important');
            el.style.setProperty('white-space', 'normal', 'important');
            el.style.setProperty('display', 'block', 'important');
        } else {
             el.style.setProperty('display', 'inline-block', 'important');
        }

      } else {
        el.innerText = original;
        el.style.cssText = ""; 
      }
    });

    if (isInitialLoad) {
      createBSMeter(parsedData.bs_score || 5, parsedData.verdict || "ANALYZING");
      try { chrome.runtime.sendMessage({ action: "decoding_complete" }); } catch (e) {}
    }

  } catch (error) {
    console.error("Batch Failed:", error);
    batch.forEach(el => {
        activeScrambleElements.delete(el);
        el.innerText = el.getAttribute('data-original-text');
        el.style.cssText = "";
    });
  }
}

// === HELPER: Observer ===
function startObserver() {
  observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType === 1) { 
          scanAndQueue(node); 
        }
      });
    });
  });

  observer.observe(document.body, { childList: true, subtree: true });
}

// === HELPER: Scramble ===
function startScrambleEffect() {
  const chars = "XJ9#@!%$&*?";
  scrambleInterval = setInterval(() => {
    activeScrambleElements.forEach(el => {
      if (!document.body.contains(el)) {
          activeScrambleElements.delete(el);
          return;
      }
      // Scramble logic
      const len = Math.min(el.innerText.length, 20);
      let t = "";
      for(let i=0; i<len; i++) t += chars[Math.floor(Math.random()*chars.length)];
      el.innerText = t;
      el.style.backgroundColor = "black";
      el.style.color = "#00ff00";
    });
  }, 80);
}

function createBSMeter(score, verdict) {
  const div = document.createElement('div');
  div.id = 'hoffman-bs-meter';
  let color = score > 7 ? "#ff0000" : (score > 4 ? "#ffff00" : "#00ff00");
  div.innerHTML = `
    <div style="font-size: 12px; margin-bottom: 5px;">MANIPULATION LEVEL</div>
    <div style="font-size: 32px; font-weight: bold; color: ${color}; line-height: 1;">${score}/10</div>
    <div style="font-size: 16px; margin-top: 5px; border-top: 1px solid white; padding-top: 5px;">${verdict.toUpperCase()}</div>
  `;
  div.style.cssText = `position: fixed; top: 20px; right: 20px; width: 150px; background: black; color: white; border: 3px solid white; padding: 15px; font-family: 'Impact', sans-serif; text-align: center; z-index: 999999; box-shadow: 10px 10px 0px rgba(0,0,0,0.5); transform: rotate(-2deg); pointer-events: none;`;
  document.body.appendChild(div);
}