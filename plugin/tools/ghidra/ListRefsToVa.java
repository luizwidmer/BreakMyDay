// Offline xrefs for explicitly supplied Ghidra virtual addresses.
// Args: output file, one or more virtual addresses (for example 0x26b80).
import java.io.FileWriter;
import java.io.PrintWriter;

import ghidra.app.script.GhidraScript;
import ghidra.program.model.address.Address;
import ghidra.program.model.listing.Function;
import ghidra.program.model.symbol.Reference;
import ghidra.program.model.symbol.ReferenceIterator;

public class ListRefsToVa extends GhidraScript {
    @Override
    public void run() throws Exception {
        String[] args = getScriptArgs();
        if (args.length < 2) {
            throw new IllegalArgumentException("output path and virtual addresses required");
        }
        try (PrintWriter out = new PrintWriter(new FileWriter(args[0], false))) {
            out.println("program=" + currentProgram.getName());
            out.println("image_base=" + currentProgram.getImageBase());
            for (int i = 1; i < args.length; i++) {
                Address target = currentProgram.getAddressFactory().getDefaultAddressSpace()
                    .getAddress(Long.decode(args[i]));
                out.println("\n=== target " + target + " ===");
                ReferenceIterator refs = currentProgram.getReferenceManager().getReferencesTo(target);
                int count = 0;
                while (refs.hasNext()) {
                    Reference ref = refs.next();
                    Function function = currentProgram.getFunctionManager()
                        .getFunctionContaining(ref.getFromAddress());
                    out.println("from=" + ref.getFromAddress() + " kind=" + ref.getReferenceType()
                        + " function=" + (function == null ? "none" : function.getEntryPoint()));
                    count++;
                }
                out.println("count=" + count);
            }
        }
    }
}
