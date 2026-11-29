import { ipcMain, type BrowserWindow } from 'electron'
import { copyEntry, type CopySource, type CopyTarget } from './copyEntry'
import { cloudStatus, connectGoogle, disconnectGoogle } from './googleAuth'
import {
  createDriveFile,
  createDriveFolder,
  downloadDriveFile,
  driveLocalPath,
  listDrive,
  driveFolderUrl,
  renameDriveCopy,
  renameDriveItem,
  setUploadListener,
  trashDriveItem,
  uploadLocalEntry
} from './drive'
import {
  addGithubLink,
  browseGithubRepo,
  cancelGithubLogin,
  commitGithubLocal,
  pushGithubLink,
  removeQueuedCommit,
  countGithubPulls,
  exportGithubLink,
  createGithubRepo,
  unlinkGithubRepo,
  deleteGithubRepo,
  deleteGithubBranch,
  createGithubEntry,
  deleteGithubFile,
  deleteGithubDir,
  renameGithubCopy,
  renameGithubFile,
  listGithubBranches,
  openGithubBranch,
  createGithubBranch,
  listGithubCommits,
  disconnectGithub,
  finishGithubLogin,
  githubImageProxyUrls,
  githubRawInfo,
  githubStatus,
  listGithubLinks,
  listGithubRepos,
  removeGithubLink,
  setGithubSavedListener,
  startGithubLogin
} from './github'

export function registerCloudIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('cloud:getStatus', () => cloudStatus())
  ipcMain.handle('cloud:connectGoogle', (_e, options?: { privateWindow?: boolean }) =>
    connectGoogle(options)
  )
  ipcMain.handle('cloud:disconnectGoogle', () => disconnectGoogle())

  setUploadListener((event) => getWindow()?.webContents.send('drive:upload', event))
  ipcMain.handle('drive:list', (_e, folderId: string | null) => listDrive(folderId))
  ipcMain.handle('drive:folderUrl', () => driveFolderUrl())
  ipcMain.handle('cloud:copy', (_e, src: CopySource, dst: CopyTarget) => copyEntry(src, dst))
  ipcMain.handle('drive:createFolder', (_e, parentId: string | null, name: string) =>
    createDriveFolder(parentId, name)
  )
  ipcMain.handle('drive:createFile', (_e, parentId: string | null, name: string) =>
    createDriveFile(parentId, name)
  )
  ipcMain.handle('drive:rename', (_e, id: string, name: string) => renameDriveItem(id, name))
  ipcMain.handle('drive:renameCopy', (_e, localPath: string, name: string) =>
    renameDriveCopy(localPath, name)
  )
  ipcMain.handle('drive:trash', (_e, id: string) => trashDriveItem(id))
  ipcMain.handle('drive:localPath', (_e, id: string, name: string) => driveLocalPath(id, name))
  ipcMain.handle('drive:uploadLocal', (_e, sourcePath: string, parentId: string | null) =>
    uploadLocalEntry(sourcePath, parentId)
  )
  ipcMain.handle('drive:download', (_e, id: string, name: string) => downloadDriveFile(id, name))

  setGithubSavedListener(() => getWindow()?.webContents.send('github:saved'))
  ipcMain.handle('github:getStatus', () => githubStatus())
  ipcMain.handle('github:startLogin', () => startGithubLogin())
  ipcMain.handle('github:finishLogin', () => finishGithubLogin())
  ipcMain.handle('github:cancelLogin', () => cancelGithubLogin())
  ipcMain.handle('github:disconnect', () => disconnectGithub())
  ipcMain.handle('github:browse', (_e, repo: string) => browseGithubRepo(repo))
  ipcMain.handle('github:listBranches', (_e, id: string) => listGithubBranches(id))
  ipcMain.handle('github:openBranch', (e, id: string, branch: string) =>
    openGithubBranch(id, branch, (done, total) => {
      if (!e.sender.isDestroyed()) e.sender.send('github:addProgress', { done, total })
    })
  )
  ipcMain.handle('github:createBranch', (e, id: string, name: string) =>
    createGithubBranch(id, name, (done, total) => {
      if (!e.sender.isDestroyed()) e.sender.send('github:addProgress', { done, total })
    })
  )
  ipcMain.handle('github:listLinks', () => listGithubLinks())
  ipcMain.handle('github:listRepos', () => listGithubRepos())
  ipcMain.handle(
    'github:addLink',
    (e, args: { owner: string; repo: string; branch: string; dir: string; files: string[] }) =>
      addGithubLink(args, (done, total) => {
        if (!e.sender.isDestroyed()) e.sender.send('github:addProgress', { done, total })
      })
  )
  ipcMain.handle('github:removeLink', (_e, id: string) => removeGithubLink(id))
  ipcMain.handle('github:commit', (_e, id: string, message: string) =>
    commitGithubLocal(id, message)
  )
  ipcMain.handle('github:exportLink', (_e, id: string) => exportGithubLink(id))
  ipcMain.handle('github:createRepo', (_e, name: string, description: string) =>
    createGithubRepo(name, description)
  )
  ipcMain.handle('github:unlinkRepo', (_e, id: string, saveLocal: boolean) =>
    unlinkGithubRepo(id, saveLocal === true)
  )
  ipcMain.handle('github:deleteBranch', (_e, id: string, saveLocal: boolean) =>
    deleteGithubBranch(id, saveLocal === true)
  )
  ipcMain.handle('github:deleteRepo', (_e, id: string, saveLocal: boolean) =>
    deleteGithubRepo(id, saveLocal === true)
  )
  ipcMain.handle('github:countPulls', (_e, id: string) => countGithubPulls(id))
  ipcMain.handle('github:removeQueued', (_e, id: string, time: string) =>
    removeQueuedCommit(id, time)
  )
  ipcMain.handle('github:push', (e, id: string) =>
    pushGithubLink(id, (done, total) => {
      if (!e.sender.isDestroyed()) e.sender.send('github:pushProgress', { done, total })
    })
  )
  ipcMain.handle('github:renameFile', (_e, id: string, path: string, name: string) =>
    renameGithubFile(id, path, name)
  )
  ipcMain.handle('github:renameCopy', (_e, localPath: string, name: string) =>
    renameGithubCopy(localPath, name)
  )
  ipcMain.handle('github:deleteFile', (_e, id: string, path: string) => deleteGithubFile(id, path))
  ipcMain.handle('github:deleteDir', (_e, id: string, dir: string) => deleteGithubDir(id, dir))
  ipcMain.handle('github:listCommits', (_e, id: string) => listGithubCommits(id))
  ipcMain.handle(
    'github:createEntry',
    (_e, id: string, parent: string, name: string, kind: 'file' | 'dir') =>
      createGithubEntry(id, parent, name, kind === 'dir' ? 'dir' : 'file')
  )
  ipcMain.handle('github:rawInfo', (_e, localPath: string) => githubRawInfo(localPath))
  ipcMain.handle('github:imageProxyUrls', (_e, urls: unknown) =>
    githubImageProxyUrls(Array.isArray(urls) ? urls.filter((u) => typeof u === 'string') : [])
  )
}
