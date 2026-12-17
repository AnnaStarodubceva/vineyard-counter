function manifest = sampleFrames(videoFile, outputFolder, intervalSeconds)
%SAMPLEFRAMES Save a video sample and a CSV with the source timestamps.
arguments
    videoFile (1,1) string
    outputFolder (1,1) string
    intervalSeconds (1,1) double {mustBePositive,mustBeFinite} = 1
end

video = VideoReader(videoFile);
if isfolder(outputFolder) && numel(dir(outputFolder)) > 2
    error("sampleFrames:NonEmptyFolder", "Choose an empty output folder for this clip.");
end
if ~isfolder(outputFolder)
    [created, reason] = mkdir(outputFolder);
    if ~created
        error("sampleFrames:CreateFolder", "%s", reason);
    end
end

nextTime = 0;
frameIndex = 0;
names = strings(0,1);
times = zeros(0,1);
indices = zeros(0,1);
while hasFrame(video)
    timestamp = video.CurrentTime;
    frame = readFrame(video);
    frameIndex = frameIndex + 1;
    if timestamp + 1e-6 < nextTime
        continue
    end
    name = compose("frame_%06d.png", frameIndex);
    imwrite(frame, fullfile(outputFolder, name));
    names(end+1,1) = name;
    times(end+1,1) = timestamp;
    indices(end+1,1) = frameIndex;
    nextTime = (floor((timestamp + 1e-6) / intervalSeconds) + 1) * intervalSeconds;
end

source = repmat(videoFile, numel(names), 1);
manifest = table(source, indices, times, names, VariableNames=["Video","FrameNumber","TimeSeconds","Image"]);
writetable(manifest, fullfile(outputFolder, "frames.csv"));
end
