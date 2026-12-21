const extension = "shclogic";
const extensions = [extension];
const isGraph = file => extensions.includes(file?.extension);
const graphName = name => name.replace(/\.shclogic$/i, "");
module.exports = {extension,extensions,isGraph,graphName};
