# Frames (avi) and sound (wav) -> H.264/AAC mp4, with the encoder that is part of Windows. Called by encode.py.
param([string]$Video, [string]$Audio, [string]$Out, [uint32]$W, [uint32]$H, [uint32]$Fps, [uint32]$Bitrate)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$File = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$Folder = [Windows.Storage.StorageFolder, Windows.Storage, ContentType = WindowsRuntime]
$Clip = [Windows.Media.Editing.MediaClip, Windows.Media.Editing, ContentType = WindowsRuntime]
$Sound = [Windows.Media.Editing.BackgroundAudioTrack, Windows.Media.Editing, ContentType = WindowsRuntime]
$Profile4 = [Windows.Media.MediaProperties.MediaEncodingProfile, Windows.Media.MediaProperties, ContentType = WindowsRuntime]
$Reason = [Windows.Media.Transcoding.TranscodeFailureReason, Windows.Media.Transcoding, ContentType = WindowsRuntime]
$null = [Windows.Media.Editing.MediaComposition, Windows.Media.Editing, ContentType = WindowsRuntime]
$tasks = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$plain = $tasks | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$long = $tasks | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperationWithProgress`2' } | Select-Object -First 1
function Wait-Op($op, $type) { $t = $plain.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(); $t.Result }

$videoFile = Wait-Op ($File::GetFileFromPathAsync($Video)) $File
$audioFile = Wait-Op ($File::GetFileFromPathAsync($Audio)) $File
$dir = Wait-Op ($Folder::GetFolderFromPathAsync((Split-Path $Out))) $Folder
$target = Wait-Op ($dir.CreateFileAsync((Split-Path $Out -Leaf), [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) $File
$film = New-Object Windows.Media.Editing.MediaComposition
$clip1 = Wait-Op ($Clip::CreateFromFileAsync($videoFile)) $Clip
$sound1 = Wait-Op ($Sound::CreateFromFileAsync($audioFile)) $Sound
$null = [System.Collections.Generic.ICollection[Windows.Media.Editing.MediaClip]].GetMethod('Add').Invoke($film.Clips, @($clip1))
$null = [System.Collections.Generic.ICollection[Windows.Media.Editing.BackgroundAudioTrack]].GetMethod('Add').Invoke($film.BackgroundAudioTracks, @($sound1))
$p = $Profile4::CreateMp4([Windows.Media.MediaProperties.VideoEncodingQuality]::HD1080p)
$p.Video.Width = $W; $p.Video.Height = $H; $p.Video.Bitrate = $Bitrate
$p.Video.FrameRate.Numerator = $Fps; $p.Video.FrameRate.Denominator = 1
$render = $film.RenderToFileAsync($target, [Windows.Media.Editing.MediaTrimmingPreference]::Precise, $p)
$t = $long.MakeGenericMethod($Reason, [double]).Invoke($null, @($render)); $t.Wait()
if ("$($t.Result)" -ne 'None') { Write-Error "transcode: $($t.Result)"; exit 2 }
