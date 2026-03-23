// -------- USER CONFIGURATION ---------
const OBS_CONFIG = {
    url: 'ws://127.0.0.1:4455',
    password: 'XCPvopoDJPWQ41m9' // <-- IMPORTANT: SET YOUR OBS-WEBSOCKET PASSWORD
};

const SCENE_NAME = "main_scene";
const ASSET_PATHS = {
    balls: "asstes/balls/",
    flags: "asstes/flag/",
    players: "Players.json"
};

const ALL_FLAGS = ['TN', 'FR', 'DZ'];
const BALLS_COUNT = 9;

// --------- DOM Elements Caching --------
const ui = {
    status: document.getElementById('status'),
    statusText: document.querySelector('.status-text'),
    cam1Btn: document.getElementById('cam1-btn'),
    cam2Btn: document.getElementById('cam2-btn'),
    p1: {
        name: document.getElementById('player1-name'),
        score: document.getElementById('player1-score'),
        flag: document.getElementById('player1-flag'),
        color: document.getElementById('player1-color')
    },
    p2: {
        name: document.getElementById('player2-name'),
        score: document.getElementById('player2-score'),
        flag: document.getElementById('player2-flag'),
        color: document.getElementById('player2-color')
    },
    ballsContainer: document.getElementById('balls-container'),
    resetBallsBtn: document.getElementById('reset-balls'),
    // New UI elements
    raceToSelect: document.getElementById('race-to'),
    raceDisplay: document.getElementById('race-display'),
    leftArrowBtn: document.getElementById('left-arrow-btn'),
    rightArrowBtn: document.getElementById('right-arrow-btn'),
    sceneSelect: document.getElementById('scene-select'),
    transitionSelect: document.getElementById('transition-select'),
    transitionBtn: document.getElementById('transition-btn'),
    // Popup elements
    popupOverlay: document.getElementById('ball-popup-overlay'),
    popupBallNumber: document.getElementById('popup-ball-number'),
    popupPlayer1Option: document.getElementById('popup-player1-option'),
    popupPlayer2Option: document.getElementById('popup-player2-option'),
    popupPlayer1Name: document.getElementById('popup-player1-name'),
    popupPlayer2Name: document.getElementById('popup-player2-name'),
    popupPlayer1Color: document.getElementById('popup-player1-color'),
    popupPlayer2Color: document.getElementById('popup-player2-color'),
    popupPlayer1Hex: document.getElementById('popup-player1-hex'),
    popupPlayer2Hex: document.getElementById('popup-player2-hex'),
    popupConfirm: document.getElementById('popup-confirm'),
    popupReset: document.getElementById('popup-reset'),
    popupClose: document.getElementById('popup-close')
};

// -------- Application State ---------
const obs = new OBSWebSocket();
let sceneCache = new Map();
let playersList = [];
let availableScenes = [];
let availableTransitions = [];
let currentRaceTo = 9;
let ballStates = {}; // Track ball states: { ballId: { assigned: false, player: null } }
let currentBallId = null; // Currently selected ball in popup
let selectedPopupPlayer = null; // Selected player in popup

// Initialize ball states
for (let i = 1; i <= BALLS_COUNT; i++) {
    ballStates[i] = { assigned: false, player: null };
}

// ---- Core OBS Interaction Functions ----
obs.on('Identified', async () => {
    ui.statusText.textContent = 'Connected ✅';
    ui.status.classList.remove('disconnected');
    ui.status.classList.add('connected');
    console.log('Connected to OBS. Initializing state...');
    await syncFullStateFromOBS();
    await loadScenesAndTransitions();
});

obs.on('ConnectionClosed', () => {
    ui.statusText.textContent = 'Disconnected ❌ Retrying...';
    ui.status.classList.add('disconnected');
    ui.status.classList.remove('connected');
    sceneCache.clear();
});

async function connectToOBS() {
    try {
        await obs.connect(OBS_CONFIG.url, OBS_CONFIG.password);
    } catch (error) {
        ui.statusText.textContent = 'Connection Failed ❌';
        console.error('OBS connection failed:', error);
        setTimeout(connectToOBS, 5000);
    }
}

async function syncFullStateFromOBS() {
    try {
        const { sceneItems } = await obs.call('GetSceneItemList', { sceneName: SCENE_NAME });
        sceneCache.clear();

        const textSourceNames = [];
        sceneItems.forEach(item => {
            sceneCache.set(item.sourceName, { id: item.sceneItemId, isVisible: item.sceneItemEnabled });
            if (item.sourceName.startsWith('Ball_')) {
                const ballNum = parseInt(item.sourceName.match(/\d+/)[0]);
                const ballBtn = document.getElementById(`ball-btn-${ballNum}`);
                if (ballBtn) {
                    // Check if ball has grayscale filter
                    ballStates[ballNum] = {
                        assigned: !item.sceneItemEnabled || item.filters?.some(f => f.type === 'color_filter'),
                        player: null
                    };
                    updateBallButtonState(ballNum);
                }
            }
            if (item.sourceType === "text_gdiplus_v3" || item.sourceType === "text_ftx_source_v2") {
                textSourceNames.push(item.sourceName);
            }
        });

        const textPromises = textSourceNames.map(name =>
            obs.call('GetInputSettings', { inputName: name }).then(res => ({ name, text: res.inputSettings.text }))
        );

        const textSources = await Promise.all(textPromises);
        updateUIFromFetchedState(textSources);
        console.log('OBS state synchronized.');
    } catch (error) {
        console.error('Failed to sync state from OBS:', error);
        alert(`Error: Could not get items from scene "${SCENE_NAME}". Check console for details.`);
    }
}

// Helper function to set source visibility in specific scenes
async function setSourceVisibilityInScene(sceneName, sourceName, visible) {
    try {
        const { sceneItems } = await obs.call('GetSceneItemList', { sceneName: sceneName });
        const sourceItem = sceneItems.find(item => item.sourceName === sourceName);

        if (sourceItem) {
            await obs.call('SetSceneItemEnabled', {
                sceneName: sceneName,
                sceneItemId: sourceItem.sceneItemId,
                sceneItemEnabled: visible
            });
            console.log(`${visible ? 'Showed' : 'Hidden'} ${sourceName} in scene ${sceneName}`);
        } else {
            console.warn(`Source ${sourceName} not found in scene ${sceneName}`);
        }
    } catch (error) {
        console.error(`Failed to set visibility for ${sourceName} in scene ${sceneName}:`, error);
    }
}

async function loadScenesAndTransitions() {
    try {
        // Load scenes
        const scenesResponse = await obs.call('GetSceneList');
        availableScenes = scenesResponse.scenes;

        ui.sceneSelect.innerHTML = '';
        availableScenes.forEach(scene => {
            const option = document.createElement('option');
            option.value = scene.sceneName;
            option.textContent = scene.sceneName;
            if (scene.sceneName === scenesResponse.currentProgramSceneName) {
                option.selected = true;
            }
            ui.sceneSelect.appendChild(option);
        });

        // Load transitions
        const transitionsResponse = await obs.call('GetSceneTransitionList');
        availableTransitions = transitionsResponse.transitions;

        ui.transitionSelect.innerHTML = '';
        availableTransitions.forEach(transition => {
            const option = document.createElement('option');
            option.value = transition.transitionName;
            option.textContent = transition.transitionName;
            if (transition.transitionName === transitionsResponse.currentSceneTransitionName) {
                option.selected = true;
            }
            ui.transitionSelect.appendChild(option);
        });

        console.log('Scenes and transitions loaded.');
    } catch (error) {
        console.error('Failed to load scenes and transitions:', error);
    }
}

function updateUIFromFetchedState(textSources) {
    const p1Name = textSources.find(t => t.name === "Player1_Name")?.text;
    const p2Name = textSources.find(t => t.name === "Player2_Name")?.text;
    const p1Score = textSources.find(t => t.name === "Player1_Score")?.text;
    const p2Score = textSources.find(t => t.name === "Player2_Score")?.text;

    if (p1Score) ui.p1.score.value = p1Score;
    if (p2Score) ui.p2.score.value = p2Score;

    const p1Index = playersList.findIndex(p => p.name === p1Name);
    const p2Index = playersList.findIndex(p => p.name === p2Name);

    if (p1Index !== -1) {
        ui.p1.name.value = p1Index;
        selectPlayer(1, p1Index);
    }
    if (p2Index !== -1) {
        ui.p2.name.value = p2Index;
        selectPlayer(2, p2Index);
    }
}

async function setItemVisibility(sourceName, isVisible) {
    const item = sceneCache.get(sourceName);
    if (!item) return console.warn(`Source "${sourceName}" not found in cache.`);
    if (item.isVisible === isVisible) return;

    try {
        await obs.call('SetSceneItemEnabled', {
            sceneName: SCENE_NAME,
            sceneItemId: item.id,
            sceneItemEnabled: isVisible
        });
        item.isVisible = isVisible;
    } catch (error) {
        console.error(`Failed to set visibility for ${sourceName}:`, error);
    }
}

async function updateText(sourceName, text) {
    try {
        await obs.call('SetInputSettings', { inputName: sourceName, inputSettings: { text } });
    } catch (error) {
        console.error(`Failed to update text for ${sourceName}:`, error);
    }
}

// ---- Color Management Functions ----
async function updatePlayerColor(playerNum, hexColor) {
    const sourceName = `Player${playerNum}_Color`;
    
    // Convert hex to RGB
    const r = parseInt(hexColor.slice(1, 3), 16);
    const g = parseInt(hexColor.slice(3, 5), 16);
    const b = parseInt(hexColor.slice(5, 7), 16);
    
    // Convert to ABGR format (OBS uses ABGR)
    const abgr = (255 << 24) | (b << 16) | (g << 8) | r;

    try {
        await obs.call('SetInputSettings', {
            inputName: sourceName,
            inputSettings: { color: abgr }
        });
        console.log(`Updated ${sourceName} to ${hexColor} (ABGR: ${abgr})`);
    } catch (error) {
        console.error(`Failed to update color for ${sourceName}:`, error);
    }
}

async function setBallReferenceColor(ballId, hexColor) {
    const sourceName = `Ball_${ballId}_Player_Referance`;
    
    // Convert hex to RGB
    const r = parseInt(hexColor.slice(1, 3), 16);
    const g = parseInt(hexColor.slice(3, 5), 16);
    const b = parseInt(hexColor.slice(5, 7), 16);
    
    // Convert to ABGR format (OBS uses ABGR)
    const abgr = (255 << 24) | (b << 16) | (g << 8) | r;

    try {
        await obs.call('SetInputSettings', {
            inputName: sourceName,
            inputSettings: { color: abgr }
        });
        console.log(`Updated ${sourceName} to ${hexColor} (ABGR: ${abgr})`);
    } catch (error) {
        console.error(`Failed to update ball reference color for ${sourceName}:`, error);
    }
}

async function setBallGrayscaleFilter(ballId, enable) {
    const sourceName = `Ball_${ballId}.png`;
    const item = sceneCache.get(sourceName);
    if (!item) return;

    try {
        if (enable) {
            // Add grayscale filter
            await obs.call('CreateSourceFilter', {
                sourceName: sourceName,
                filterName: 'grayscale_filter',
                filterKind: 'color_filter_v2',
                filterSettings: {
                    saturation: -1.0,
                    gamma: 0.0,
                    contrast: 0.0,
                    brightness: 0.0
                }
            });
        } else {
            // Remove grayscale filter
            await obs.call('RemoveSourceFilter', {
                sourceName: sourceName,
                filterName: 'grayscale_filter'
            });
        }
        console.log(`${enable ? 'Added' : 'Removed'} grayscale filter for ${sourceName}`);
    } catch (error) {
        if (!error.message.includes('already exists') && !error.message.includes('does not exist')) {
            console.error(`Failed to ${enable ? 'add' : 'remove'} grayscale filter for ${sourceName}:`, error);
        }
    }
}

// ---- Popup Functions ----
function showBallPopup(ballId) {
    currentBallId = ballId;
    selectedPopupPlayer = null;
    
    // Update popup content
    ui.popupBallNumber.textContent = ballId;
    
    // Update player names
    const p1Index = ui.p1.name.value;
    const p2Index = ui.p2.name.value;
    
    ui.popupPlayer1Name.textContent = p1Index ? playersList[p1Index]?.name || 'No player selected' : 'No player selected';
    ui.popupPlayer2Name.textContent = p2Index ? playersList[p2Index]?.name || 'No player selected' : 'No player selected';
    
    // Update colors
    const p1Color = ui.p1.color.value;
    const p2Color = ui.p2.color.value;
    
    ui.popupPlayer1Color.style.backgroundColor = p1Color;
    ui.popupPlayer2Color.style.backgroundColor = p2Color;
    ui.popupPlayer1Hex.textContent = p1Color.toUpperCase();
    ui.popupPlayer2Hex.textContent = p2Color.toUpperCase();
    
    // Reset selections
    ui.popupPlayer1Option.classList.remove('selected');
    ui.popupPlayer2Option.classList.remove('selected');
    ui.popupConfirm.disabled = true;
    
    // Show popup
    ui.popupOverlay.classList.add('active');
}

function hidePopup() {
    ui.popupOverlay.classList.remove('active');
    currentBallId = null;
    selectedPopupPlayer = null;
}

function selectPopupPlayer(playerNum) {
    selectedPopupPlayer = playerNum;
    
    ui.popupPlayer1Option.classList.toggle('selected', playerNum === 1);
    ui.popupPlayer2Option.classList.toggle('selected', playerNum === 2);
    
    ui.popupConfirm.disabled = false;
}

async function confirmBallAssignment() {
    if (!currentBallId || !selectedPopupPlayer) return;
    
    const ballState = ballStates[currentBallId];
    const playerColor = selectedPopupPlayer === 1 ? ui.p1.color.value : ui.p2.color.value;
    
    // Assign ball to selected player
    ballState.assigned = true;
    ballState.player = selectedPopupPlayer;
    
    // Apply grayscale filter to ball
    await setBallGrayscaleFilter(currentBallId, true);
    
    // Set ball reference color to player color
    await setBallReferenceColor(currentBallId, playerColor);
    
    updateBallButtonState(currentBallId);
    hidePopup();
}

async function resetBallFromPopup() {
    if (!currentBallId) return;
    
    const ballState = ballStates[currentBallId];
    
    // Reset ball (unassign)
    ballState.assigned = false;
    ballState.player = null;
    
    // Remove grayscale filter
    await setBallGrayscaleFilter(currentBallId, false);
    
    // Reset ball reference color to white
    await setBallReferenceColor(currentBallId, '#ffffff');
    
    updateBallButtonState(currentBallId);
    hidePopup();
}

// ---- UI Control Functions ----
function updateBallButtonState(ballId) {
    const ballBtn = document.getElementById(`ball-btn-${ballId}`);
    const ballState = ballStates[ballId];
    if (!ballBtn) return;

    ballBtn.classList.remove('assigned', 'player1', 'player2');
    
    if (ballState.assigned) {
        ballBtn.classList.add('assigned');
        if (ballState.player === 1) {
            ballBtn.classList.add('player1');
        } else if (ballState.player === 2) {
            ballBtn.classList.add('player2');
        }
    }
}

function selectPlayer(playerNum, selectedIndex) {
    const player = playersList[selectedIndex];
    if (!player) return;

    const nameSource = `Player${playerNum}_Name`;
    const flagPrefix = `Player${playerNum}_Flag_`;
    const uiElements = (playerNum === 1) ? ui.p1 : ui.p2;

    updateText(nameSource, player.name);
    uiElements.flag.src = `${ASSET_PATHS.flags}${player.flag}.png`;

    ALL_FLAGS.forEach(flagCode => {
        setItemVisibility(`${flagPrefix}${flagCode}`, flagCode === player.flag);
    });
}

// FIXED: Race to display function - unified and corrected
function updateRaceTo(raceNumber) {
    raceNumber = parseInt(raceNumber);
    currentRaceTo = raceNumber;
    const displayText = `Race To ${raceNumber}`;

    // Update the UI display element
    if (ui.raceDisplay) {
        ui.raceDisplay.textContent = displayText;
    }

    // Update OBS text source if you have one named "race_to" or similar
    updateText('race_to', displayText);

    console.log(`Race display updated: ${displayText}`);
}

function toggleArrow(direction) {
    if (direction === 'left') {
        ui.leftArrowBtn.classList.add('active');
        ui.rightArrowBtn.classList.remove('active');
        setItemVisibility('Left Arrow.png', true);
        setItemVisibility('Right Arrow.png', false);
    } else {
        ui.rightArrowBtn.classList.add('active');
        ui.leftArrowBtn.classList.remove('active');
        setItemVisibility('Left Arrow.png', false);
        setItemVisibility('Right Arrow.png', true);
    }
    console.log(`${direction} arrow activated`);
}

async function switchScene(sceneName) {
    try {
        await obs.call('SetCurrentProgramScene', { sceneName: sceneName });
        console.log(`Switched to scene: ${sceneName}`);
    } catch (error) {
        console.error('Failed to switch scene:', error);
        alert('Failed to switch scene. Make sure the scene exists.');
    }
}

async function setTransition(transitionName) {
    try {
        await obs.call('SetCurrentSceneTransition', { transitionName: transitionName });
        console.log(`Set transition to: ${transitionName}`);
    } catch (error) {
        console.error('Failed to set transition:', error);
        alert('Failed to set transition. Make sure the transition exists.');
    }
}

async function applyTransition() {
    const selectedScene = ui.sceneSelect.value;
    const selectedTransition = ui.transitionSelect.value;

    if (!selectedScene || !selectedTransition) {
        alert('Please select both a scene and transition.');
        return;
    }

    try {
        // Check if it's a "be right back" scene (case insensitive)
        if (/be.*right.*back|break/i.test(selectedScene)) {
            const breakTime = prompt('Enter break duration in minutes (5 or 10):', '5');
            const duration = parseInt(breakTime);

            if (duration === 5) {
                await setSourceVisibilityInScene(selectedScene, '5_Minute_Timer', true);
                await setSourceVisibilityInScene(selectedScene, '10_Minute_Timer', false);
                console.log('Set to 5 minute break timer');
            } else if (duration === 10) {
                await setSourceVisibilityInScene(selectedScene, '5_Minute_Timer', false);
                await setSourceVisibilityInScene(selectedScene, '10_Minute_Timer', true);
                console.log('Set to 10 minute break timer');
            } else {
                await setSourceVisibilityInScene(selectedScene, '5_Minute_Timer', true);
                await setSourceVisibilityInScene(selectedScene, '10_Minute_Timer', false);
                console.log('Invalid input, defaulting to 5 minute break timer');
            }
        }

        // Set the transition first
        await setTransition(selectedTransition);

        // Then switch to the scene
        await switchScene(selectedScene);

        // Visual feedback
        ui.transitionBtn.style.background = 'var(--success-gradient)';
        ui.transitionBtn.style.transform = 'scale(0.95)';
        setTimeout(() => {
            ui.transitionBtn.style.background = '';
            ui.transitionBtn.style.transform = '';
        }, 200);

        console.log(`Applied transition ${selectedTransition} to scene ${selectedScene}`);
    } catch (error) {
        console.error('Failed to apply transition:', error);
        alert('Failed to apply transition.');
    }
}

// ---- Initialization and Event Listeners Setup ----
async function loadPlayers() {
    try {
        const response = await fetch(ASSET_PATHS.players);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        playersList = (await response.json()).Players;

        [ui.p1.name, ui.p2.name].forEach(selectElement => {
            selectElement.innerHTML = '<option value="">Select Player...</option>';
            playersList.forEach((player, index) => {
                selectElement.add(new Option(player.name, index));
            });
        });
    } catch (error) {
        alert('FATAL ERROR: Could not load Players.json. App cannot start.');
        console.error(error);
    }
}

function createBallButtons() {
    ui.ballsContainer.innerHTML = '';
    for (let i = 1; i <= BALLS_COUNT; i++) {
        const btn = document.createElement('button');
        btn.className = 'ball-btn';
        btn.id = `ball-btn-${i}`;
        btn.title = `Toggle Ball ${i}`;
        btn.innerHTML = `<img src="${ASSET_PATHS.balls}${i}.png" alt="Ball ${i}">`;
        btn.onclick = () => showBallPopup(i);
        ui.ballsContainer.appendChild(btn);
    }
}

function setupEventListeners() {
    // Existing event listeners
    ui.cam1Btn.onclick = () => {
        setItemVisibility('camera_1', true);
        setItemVisibility('camera_2', false);
    };
    ui.cam2Btn.onclick = () => {
        setItemVisibility('camera_1', false);
        setItemVisibility('camera_2', true);
    };

    ui.p1.name.onchange = (e) => selectPlayer(1, e.target.value);
    ui.p2.name.onchange = (e) => selectPlayer(2, e.target.value);

    ui.p1.score.onchange = (e) => updateText('Player1_Score', e.target.value);
    ui.p2.score.onchange = (e) => updateText('Player2_Score', e.target.value);

    // Color event listeners
    ui.p1.color.onchange = (e) => updatePlayerColor(1, e.target.value);
    ui.p2.color.onchange = (e) => updatePlayerColor(2, e.target.value);

    ui.resetBallsBtn.onclick = async () => {
        for (let i = 1; i <= BALLS_COUNT; i++) {
            if (ballStates[i].assigned) {
                ballStates[i].assigned = false;
                ballStates[i].player = null;
                
                // Remove grayscale filter
                await setBallGrayscaleFilter(i, false);
                
                // Reset ball reference color to white
                await setBallReferenceColor(i, '#ffffff');
                
                updateBallButtonState(i);
            }
        }
    };

    // Popup event listeners
    ui.popupPlayer1Option.onclick = () => selectPopupPlayer(1);
    ui.popupPlayer2Option.onclick = () => selectPopupPlayer(2);
    ui.popupConfirm.onclick = confirmBallAssignment;
    ui.popupReset.onclick = resetBallFromPopup;
    ui.popupClose.onclick = hidePopup;
    
    // Close popup when clicking overlay
    ui.popupOverlay.onclick = (e) => {
        if (e.target === ui.popupOverlay) {
            hidePopup();
        }
    };

    // FIXED: Event listener for race-to dropdown
    ui.raceToSelect.onchange = (e) => updateRaceTo(e.target.value);

    ui.leftArrowBtn.onclick = () => toggleArrow('left');
    ui.rightArrowBtn.onclick = () => toggleArrow('right');

    ui.sceneSelect.onchange = () => {
        console.log(`Scene selected: ${ui.sceneSelect.value}`);
    };

    ui.transitionSelect.onchange = () => {
        console.log(`Transition selected: ${ui.transitionSelect.value}`);
    };

    ui.transitionBtn.onclick = applyTransition;
}

// -------- SPONSOR MANAGEMENT --------

// List of all sponsors (matching your OBS source names)
const SPONSORS = [
    'BLUE ISLAND',
    'Blé Doré',
    'GOLDEN ALU',
    'peri',
    'RBM PROTECT',
    'TAOM',
    'Youtube Transition',
    'Timeline 1 redix transition' 
];

// Track active sponsor timeouts
let sponsorTimeouts = new Map();

// Function to show sponsor pub with auto-hide after 4 seconds
// Function to show sponsor pub with auto-hide after 4 seconds
async function showSponsorPub(sponsorName) {
    // Handle different file extensions
    let sourceName;
    if (sponsorName === 'Timeline 1 redix transition') {
        sourceName = `${sponsorName}.mov`;
    } else {
        sourceName = `${sponsorName}.webm`;
    }
    
    const statusElement = document.getElementById('sponsor-status');
    const buttonElement = document.getElementById(getSponsorButtonId(sponsorName));

    // Check if source exists in cache
    if (!sceneCache.has(sourceName)) {
        console.warn(`Sponsor source "${sourceName}" not found in scene cache.`);
        alert(`Sponsor "${sponsorName}" not found in OBS. Make sure the source is added to main_scene.`);
        return;
    }

    const item = sceneCache.get(sourceName);

    // Clear any existing timeout for this sponsor
    if (sponsorTimeouts.has(sponsorName)) {
        clearTimeout(sponsorTimeouts.get(sponsorName));
        sponsorTimeouts.delete(sponsorName);
    }

    try {
        // Show the sponsor video
        await obs.call('SetSceneItemEnabled', {
            sceneName: SCENE_NAME,
            sceneItemId: item.id,
            sceneItemEnabled: true
        });

        // Update cache
        item.isVisible = true;

        // Update UI
        buttonElement.classList.add('active');
        statusElement.textContent = `${sponsorName} is showing...`;
        statusElement.classList.add('active');

        console.log(`${sourceName} is now visible`);

        // Auto-hide after 4 seconds
        const timeoutId = setTimeout(async () => {
            try {
                await obs.call('SetSceneItemEnabled', {
                    sceneName: SCENE_NAME,
                    sceneItemId: item.id,
                    sceneItemEnabled: false
                });

                // Update cache
                item.isVisible = false;

                // Update UI
                buttonElement.classList.remove('active');
                statusElement.textContent = 'All sponsors hidden';
                statusElement.classList.remove('active');

                console.log(`${sourceName} has been hidden after 4 seconds`);

                // Remove timeout from map
                sponsorTimeouts.delete(sponsorName);

            } catch (error) {
                console.error(`Failed to hide sponsor ${sourceName}:`, error);
            }
        }, 7000);

        // Store timeout ID
        sponsorTimeouts.set(sponsorName, timeoutId);

    } catch (error) {
        console.error(`Failed to show sponsor ${sourceName}:`, error);
        alert(`Failed to show ${sponsorName}. Check console for details.`);
    }
}


// Helper function to get button ID from sponsor name
function getSponsorButtonId(sponsorName) {
    const buttonIds = {
        'BLUE ISLAND': 'blue-island-btn',
        'Blé Doré': 'ble-dore-btn',
        'GOLDEN ALU': 'golden-alu-btn',
        'peri': 'peri-btn',
        'RBM PROTECT': 'rbm-protect-btn',
        'TAOM': 'taom-btn',
        'Youtube Transition': 'youtube-btn',
        'Timeline 1 redix transition': 'redix-transition-btn' 
    };
    return buttonIds[sponsorName] || '';
}

// Function to hide all sponsors (called on initialization)
// Function to hide all sponsors (called on initialization)
async function hideAllSponsors() {
    for (const sponsorName of SPONSORS) {
        // Handle different file extensions
        let sourceName;
        if (sponsorName === 'Timeline 1 redix transition') {
            sourceName = `${sponsorName}.mov`;
        } else {
            sourceName = `${sponsorName}.webm`;
        }

        if (sceneCache.has(sourceName)) {
            const item = sceneCache.get(sourceName);

            try {
                await obs.call('SetSceneItemEnabled', {
                    sceneName: SCENE_NAME,
                    sceneItemId: item.id,
                    sceneItemEnabled: false
                });

                // Update cache
                item.isVisible = false;

                console.log(`${sourceName} hidden on initialization`);

            } catch (error) {
                console.error(`Failed to hide sponsor ${sourceName} on init:`, error);
            }
        }
    }

    // Update status
    const statusElement = document.getElementById('sponsor-status');
    if (statusElement) {
        statusElement.textContent = 'All sponsors hidden';
        statusElement.classList.remove('active');
    }
}


// Update the main initialization function
async function main() {
    createBallButtons();
    await loadPlayers();
    setupEventListeners();
    connectToOBS();

    // Initialize race to display
    updateRaceTo(currentRaceTo);

    // Initialize left arrow as active
    toggleArrow('left');

    // Initialize player colors
    setTimeout(async () => {
        await updatePlayerColor(1, ui.p1.color.value);
        await updatePlayerColor(2, ui.p2.color.value);
    }, 1000);

    // Hide all sponsors on startup (call after OBS connection)
    setTimeout(() => {
        hideAllSponsors();
    }, 2000); // Wait 2 seconds for OBS connection to be stable
}

// Run the application
main();
