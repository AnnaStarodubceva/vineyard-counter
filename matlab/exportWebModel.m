function exportWebModel(modelFile, outputFolder, imageFiles)
%EXPORTWEBMODEL Write MATLAB layer weights and reference tensors for ONNX export.
arguments
    modelFile (1,1) string
    outputFolder (1,1) string
    imageFiles (:,1) string = strings(0,1)
end
model = load(modelFile,"detector","threshold");
detector = model.detector;
net = detector.Network;
inputSize = detector.InputSize;
input = net.Layers(1);
transform = net.Layers(end);
assert(isa(input,"nnet.cnn.layer.ImageInputLayer") && string(input.Normalization) == "none");
assert(isa(transform,"nnet.cnn.layer.YOLOv2TransformLayer") && numel(detector.ClassNames) == 1);

if ~isfolder(outputFolder)
    mkdir(outputFolder);
end
file = fopen(fullfile(outputFolder,"weights.bin"),"w","ieee-le");
assert(file > 0);
cleanup = onCleanup(@() fclose(file));
sources = string(net.Connections.Source);
destinations = string(net.Connections.Destination);
output = sources(destinations == transform.Name);
assert(isscalar(output));
layers = cell(numel(net.Layers)-2,1);
for index = 2:numel(net.Layers)-1
    layer = net.Layers(index);
    inputs = sources(destinations == layer.Name | startsWith(destinations,layer.Name+"/"));
    spec = struct("name",string(layer.Name),"inputs",inputs,"tensors",{{}},"attributes",struct);
    switch class(layer)
        case "nnet.cnn.layer.Convolution2DLayer"
            spec.op = "Conv";
            shape = arrayfun(@(d) size(layer.Weights,d),[4 3 1 2]);
            spec.tensors = {writeTensor(file,permute(layer.Weights,[2 1 3 4]),shape), ...
                writeTensor(file,layer.Bias,shape(1))};
            spec.attributes = spatialAttributes(layer);
            spec.attributes.dilations = layer.DilationFactor;
        case "nnet.cnn.layer.MaxPooling2DLayer"
            spec.op = "MaxPool";
            spec.attributes = spatialAttributes(layer);
            spec.attributes.kernel_shape = layer.PoolSize;
        case "nnet.cnn.layer.BatchNormalizationLayer"
            spec.op = "BatchNormalization";
            values = {layer.Scale,layer.Offset,layer.TrainedMean,layer.TrainedVariance};
            spec.tensors = cellfun(@(v) writeTensor(file,v,numel(v)),values,UniformOutput=false);
            spec.attributes.epsilon = layer.Epsilon;
        case "nnet.cnn.layer.DepthConcatenationLayer"
            spec.op = "Concat";
            ports = layer.Name+"/"+string(layer.InputNames);
            [found,portIndices] = ismember(ports,destinations);
            assert(all(found),"Unconnected input on %s.",layer.Name);
            spec.inputs = sources(portIndices);
            spec.attributes.axis = 1;
        case "nnet.cnn.layer.ReLULayer"
            spec.op = "Relu";
        otherwise
            error("exportWebModel:UnsupportedLayer","Unsupported layer %s.",class(layer));
    end
    layers{index-1} = spec;
end
clear cleanup

zeroInput = dlarray(zeros(inputSize,"single"),"SSCB");
raw = extractdata(predict(net,zeroInput,Outputs=output));
artifact = struct("inputName",string(input.Name),"outputName",output, ...
    "inputShape",[1 inputSize([3 1 2])], ...
    "outputShape",[1 size(raw,3) size(raw,1) size(raw,2)], ...
    "anchors",detector.AnchorBoxes,"threshold",model.threshold,"layers",{layers});
writeJson(fullfile(outputFolder,"model.json"),artifact);

fixtures = cell(numel(imageFiles),1);
for index = 1:numel(imageFiles)
    original = imread(imageFiles(index));
    resized = imresize(original,inputSize(1:2));
    data = single(rescale(resized));
    raw = extractdata(predict(net,dlarray(data,"SSCB"),Outputs=output));
    prefix = "sample-"+index;
    writeArray(fullfile(outputFolder,prefix+"-input.bin"),data);
    writeArray(fullfile(outputFolder,prefix+"-output.bin"),raw);
    [boxes,scores] = detect(detector,resized,Threshold=model.threshold,ExecutionEnvironment="cpu");
    [sourceBoxes,sourceScores] = detect(detector,original,Threshold=model.threshold,ExecutionEnvironment="cpu");
    fixtures{index} = struct("name",prefix,"boxes",boxes,"scores",scores, ...
        "sourceBoxes",sourceBoxes,"sourceScores",sourceScores);
end
writeJson(fullfile(outputFolder,"fixtures.json"),fixtures);
end

function attributes = spatialAttributes(layer)
attributes = struct("strides",layer.Stride);
if string(layer.PaddingMode) == "same"
    attributes.auto_pad = "SAME_UPPER";
else
    attributes.pads = layer.PaddingSize([1 3 2 4]);
end
end

function tensor = writeTensor(file, values, shape)
tensor = struct("offset",ftell(file),"shape",shape);
assert(fwrite(file,values,"single") == numel(values));
end

function writeArray(filename, array)
file = fopen(filename,"w","ieee-le");
assert(file > 0);
cleanup = onCleanup(@() fclose(file));
value = permute(array,[2 1 3]);
assert(fwrite(file,value,"single") == numel(value));
end

function writeJson(filename, value)
file = fopen(filename,"w","n","UTF-8");
assert(file > 0);
cleanup = onCleanup(@() fclose(file));
fprintf(file,"%s",jsonencode(value));
end
