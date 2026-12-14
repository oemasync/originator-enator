const { execSync } = require('child_process')
const core = require('./core')
const fs = require('fs')
const {
    setMonitorTimeout,
    setStandbyTimeout,
    setPCDescription,
    setPCName,
    setPowerCfgHigh,
    setPowerCfgBalanced
} = require('./set')
const {
    getRecoveryDrive,
    getSerialNumber,
    getItemsToPin
} = require('./get')

const PCProfile = process.env['USERPROFILE']
const PCRoot = PCProfile.split('\\')[0]
const PCDesktop = process.env['USERPROFILE'] + '\\Desktop\\'
const PCPublic = PCRoot + '\\Users\\Public\\'
const PublicDesktop = PCPublic + 'Desktop\\'
const USBRoot = process.cwd().split('\\')[0]
const scriptsHome = USBRoot + '\\scripts\\';

function disableOneDrive() {
    const file = scriptsHome + 'DISABLE_ONEDRIVE.ps1'
    core.pShellExec(file)
}

function installSoftware() {
    const file = scriptsHome + 'INSTALL_SOFTWARE.ps1'
    core.pShellExec(file)
}

function unpinBloat() {
    const file = scriptsHome + 'UNPIN_BLOAT.ps1'
    core.pShellExec(file)
}

function setLSImg() {
    const file = scriptsHome + 'SET_LOCK_SCREEN.ps1'
    core.pShellExec(file)
}

function runSysprep() {
    const file = scriptsHome + 'sysprep.cmd'
    core.cmdShellExec(file)
}

function runAfterSysprep() {
    const file = scriptsHome + 'RunAfterSysprep.cmd'
    core.cmdShellExec(file)
}

function runCleanUp() {
    const file = scriptsHome + 'CleanUp.cmd'
    core.cmdShellExec(file)
}

function runClearLogs() {
    const file = scriptsHome + 'clearlogs.cmd'
    core.cmdShellExec(file)
}

function initializeDrives() {
    const file = scriptsHome + 'INITIALIZE_DRIVES.ps1'
    core.pShellExec(file)
}

function beforeCleanUp() {
    const file = scriptsHome + 'BEFORE_CLEANUP.ps1'
    core.pShellExec(file)
}

function setEdgeHome() {
    const file = scriptsHome + 'SET_EDGE_TO_ORIGIN.ps1'
    core.pShellExec(file)
}

function installEdge() {
    const file = scriptsHome + 'INSTALL_EDGE.ps1'
    core.pShellExec(file)
}

function eraseRemnants() {
    const file = scriptsHome + 'eraseRemnants.cmd'
    core.cmdShellExec(file)
}

function activateWindows() {
    const file = scriptsHome + '\\ORIGINator2.0\\OA3\\Assemble.ps1'
    core.pShellExec(file)
}

function runBenchmarks() {
    const file = PCRoot + '\\ORIGINator2.0\\Benchmarks\\Run.ps1'
    core.pShellExec(file)
}

function saveScores() {
    const file = scriptsHome + '\\ORIGINator2.0\\Bin\\Source\\SaveScores.ps1'
    core.pShellExec(file)
}

function runNetwork() {
    const file = scriptsHome + 'Network.cmd'
    core.cmdShellExec(file)
}

function checkDrivers() {
    const file = scriptsHome + 'checkDrivers.cmd'
    core.cmdShellExec(file)
}

function formatRecoveryDrive() {
    const corsair = getRecoveryDrive()
    if (corsair) {
        const file = scriptsHome + 'formatDrive.cmd ' + corsair
        core.cmdShellExec(file)
    } else {
        window.webContents.send('ALERT_REQUEST', 'No drive labeled "CORSAIR" found.');
    }
}

function createRecoveryDrive() {
    const corsair = getRecoveryDrive()
    if (corsair) {
        core.cmdShellExec('ROBOCOPY ' + scriptsHome + '\\Originator2.0\\Software\\USBRecovery\\Image\\ /E /Z /MT ' + corsair)
        execSync('label ' + corsair + 'USB Recover')
    } else {
        window.webContents.send('ALERT_REQUEST', 'No drive labeled "CORSAIR" found.');
    }
}

function pinPrograms() {
    const filename = 'PINTOTASKBAR.ps1'
    const toPin = getItemsToPin()
    if (toPin && toPin.length > 0) {
        toPin.forEach((item) => {
            const file = scriptsHome + filename + '"' + PublicDesktop + item + '" PIN'
            core.pShellExec(file)
        })
    } else {
        console.log('No items to pin.')
        window.webContents.send('SHELL_END', filename);
    }
}

function resetUI() {
    window.webContents.send('CLEARBEARINGS_REQUEST')
}

function runHello() {
    const file = scriptsHome + 'HELLO_WORLD.ps1'
    core.pShellExec(file)
}

function abort() {
    const processes = ["powershell.exe", "cmd.exe"]
    processes.forEach(process => {
        try {
            window.webContents.send('CLEARQUEUE_REQUEST');
            core.killProcessByName(process)
        }
        catch (error) {
            console.log(error)
        }
    })
}

function progressUpdate(data) {
    const mb = getSerialNumber()
    const json = fs.readFileSync(scriptsHome + '\\bearings.json')
    const bearings = JSON.parse(json);
    const isFound = core.findBySerial(bearings, mb)
    console.log(isFound)
    if (isFound.length <= 0) {
        bearings.push({
            Serial: mb,
            [data]: true
        })
        fs.writeFileSync(scriptsHome + '\\bearings.json', JSON.stringify(bearings));
    } else {
        bearings.forEach(bearing => {
            if (bearing.Serial === mb) {
                Object.assign(bearing, { [data]: true })
                fs.writeFileSync(scriptsHome + '\\bearings.json', JSON.stringify(bearings));
            }
        })
    }
}

function progressRequest() {
    const mb = getSerialNumber()
    const json = fs.readFileSync(scriptsHome + '\\bearings.json')
    const bearings = JSON.parse(json);
    bearings.forEach((bearing) => {
        if (bearing.Serial === mb) {
            for (const key in bearing) {
                if (!isNaN(key)) {
                    window.webContents.send('CHECK_RESPONSE2', key);
                }
            }
        }
    })
}

function progressReset() {
    const json = fs.readFileSync(scriptsHome + '\\steps.json')
    const steps = JSON.parse(json);
    for (const step in steps) {
        window.webContents.send('CHECK_RESET', step);
    }
}

function resetPC() {
    const serial = getSerialNumber()
    const json = fs.readFileSync(scriptsHome + '\\bearings.json')
    const bearings = JSON.parse(json);
    const filtered = bearings.filter(bearing => Object.values(bearing).indexOf(serial) === -1)
    fs.writeFileSync(scriptsHome + '\\bearings.json', JSON.stringify(filtered))
    progressReset()
}

function restartPC() {
    core.restartSystem()
}

module.exports = {
    disableOneDrive,
    installSoftware,
    unpinBloat,
    runSysprep,
    runAfterSysprep,
    runCleanUp,
    runClearLogs,
    initializeDrives,
    beforeCleanUp,
    setEdgeHome,
    installEdge,
    setLSImg,
    eraseRemnants,
    runHello,
    activateWindows,
    runBenchmarks,
    saveScores,
    runNetwork,
    checkDrivers,
    abort,
    createRecoveryDrive,
    resetUI,
    setPowerCfgHigh,
    setMonitorTimeout,
    setStandbyTimeout,
    setPCDescription,
    setPCName,
    setPowerCfgBalanced,
    progressUpdate,
    progressRequest,
    pinPrograms,
    formatRecoveryDrive,
    resetPC,
    restartPC
}